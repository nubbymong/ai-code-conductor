import { create } from 'zustand'
import { useSessionStore, type Session } from './sessionStore'
import { useWebviewStore } from './webviewStore'
import { useDetachedRemotesStore } from './detachedRemotesStore'
import { killSessionPty } from '../ptyTracker'
import { buildDetachedRemote } from '../utils/detachedRemotes'
import { persistSessionState } from '../session-persistence'
import { effectiveSshRuntime } from '../components/sidebar/transportBadge'
import { isContainerRuntime } from '../../shared/container-command'
import { endRemoteAndReport } from './sshEndNoticeStore'
import { keptOnMachine } from '../../shared/ssh-persistent'
import { unavailableAssistantOf } from '../../shared/providers/ids'

// SSH tmux enhancement (item 4): a one-slot store for the "you're closing a
// PERSISTENT remote session" confirmation. Any close call site (tab close,
// sidebar context menu, Delete key) routes through `requestCloseSession`; for a
// persistent SSH session that opens the dialog rather than tearing the tab down
// immediately, so the user can choose to END the remote (tmux kill-session) or
// LEAVE it running (detach + reattach later). Every other session closes
// straight away, exactly as before.

interface PendingSshClose {
  sessionId: string
  /** Display name for the dialog copy. */
  label: string
  /** The remote account descriptor, when known — shown so the user knows which
   *  remote they're ending. */
  remoteAccount?: string
  host?: string
  /** 2.1.3-beta.19 section 1.2: the session helper keeps it, not tmux. */
  helper?: boolean
}

interface SshCloseState {
  pending: PendingSshClose | null
  request: (p: PendingSshClose) => void
  clear: () => void
}

export const useSshCloseStore = create<SshCloseState>((set) => ({
  pending: null,
  request: (p) => set({ pending: p }),
  clear: () => set({ pending: null }),
}))

/**
 * Drop everything the browser pane kept for a session that is going away (#371).
 *
 * A pane runs in `persist:webview-<sessionId>`, which Chromium turns into a
 * profile directory holding that pane's cookies, localStorage and cache.
 * Session ids are minted per tile and never reused, so nothing ever came back
 * for one: every closed tile left a populated profile on disk for the life of
 * the install, with logged-in cookies for whatever had been browsed in it.
 * (`webviewStore.reset` had no callers at all, so even the in-memory pane state
 * leaked.)
 *
 * Call this ONLY where the user is closing a session for good. It is
 * deliberately NOT inside `sessionStore.removeSession`, which the Restart button
 * and an in-tile account switch also call — those re-add the SAME id a moment
 * later, and signing the user out of every site in the pane on a restart would
 * be its own bug.
 */
export function forgetSessionBrowserProfile(sessionId: string): void {
  useWebviewStore.getState().reset(sessionId)
  // Fire and forget: a profile that will not clear must never block a tab close.
  try {
    void Promise.resolve(window.electronAPI?.webview?.forget?.(sessionId)).catch(() => {})
  } catch {
    /* preload not available (tests, early boot) — the tab still closes */
  }
}

/** Close a session, first checking whether it is a persistent SSH session that
 *  warrants the End-vs-Leave-running choice. Non-persistent / non-SSH sessions
 *  close immediately (kill the local PTY + drop the tab). */
export function requestCloseSession(sessionId: string): void {
  const store = useSessionStore.getState()
  const session = store.sessions.find((s) => s.id === sessionId)
  // A tab of an assistant this version does not have runs nothing, so nothing is asked and nothing is ended.
  if (session && unavailableAssistantOf(session) !== undefined) {
    keepCardForUnavailable(session)
    killSessionPty(sessionId)
    forgetSessionBrowserProfile(sessionId)
    store.removeSession(sessionId)
    return
  }
  // Only a session confirmed running inside a tmux persistence wrapper gets the
  // choice — a non-persistent SSH session's remote dies with the connection, so
  // there is nothing to leave running or to end. 2.1.3-beta.19: so does one the
  // session helper keeps until it is ended (its mark).
  if (session && session.sessionType === 'ssh' && (session.sshTmuxPersistent === true || session.remoteVia === 'helper')) {
    useSshCloseStore.getState().request({
      sessionId,
      label: session.customName?.trim() || session.label,
      remoteAccount: session.sshRemoteAccount,
      host: session.sshConfig ? `${session.sshConfig.username}@${session.sshConfig.host}` : undefined,
      ...(session.remoteVia === 'helper' ? { helper: true } : {}),
    })
    return
  }
  // rc.14 review F12: a CONTAINER session never gets the
  // dialog (persistence is off for it by design), but its claude runs inside
  // the container, one hop past the connection we are about to drop, and
  // dropping the exec client does not reliably end it (the #572 orphan class,
  // measured live on the Rocky host). End it the way "End remote" would --
  // best-effort, session-scoped, over its own exec -- then close as before.
  // Invoked BEFORE the local kill so main resolves the target while the
  // session record still holds it; IPC order from one renderer is preserved.
  // The runtime main actually USES (structured block, or the legacy docker
  // post-command it parses) -- not `isContainerSsh`, which also accepts the
  // badge-only `dockerContainer` hint and would spawn an end exec for a
  // session that never took the container hop.
  endContainerSessionRemote(session)
  killSessionPty(sessionId)
  forgetSessionBrowserProfile(sessionId)
  store.removeSession(sessionId)
}

/**
 * The container branch of closing a session, shared by requestCloseSession
 * (above) and every bulk close (closeSessionBatch: the Sidebar's multi-select
 * Close and the section and group Close all): for an SSH session whose claude
 * runs inside a container, End the remote. No-op for every other session.
 * Call it BEFORE killSessionPty: main reads the End target as the call
 * arrives, and the kill drops it. A rootful container whose sudo needs a
 * password makes End report that Claude may still be running there;
 * endRemoteAndReport shows that notice.
 */
export function endContainerSessionRemote(session: Session | undefined): void {
  if (session && unavailableAssistantOf(session) === undefined && session.sessionType === 'ssh' && isContainerRuntime(effectiveSshRuntime(session.sshConfig))) {
    endRemoteAndReport(session.id, { sessionId: session.id, configId: session.configId })
  }
}

/** A closed tab of an assistant this version does not have: a session its machine keeps for it keeps a card in the left-running list, so a newer
 *  version finds it (2.1.3-beta.43). Every other tab is nothing to it. */
export function keepCardForUnavailable(session: Session | undefined): void {
  if (!session || unavailableAssistantOf(session) === undefined || !keptOnMachine(session)) return
  const entry = buildDetachedRemote(session, Date.now())
  if (!entry) return
  useDetachedRemotesStore.getState().add({ ...entry, assistant: session.provider })
  void persistSessionState()
}

/** "End remote": kill the remote tmux session + sidecars over a separate ssh
 *  exec, then tear down the local tab. The End call is not awaited: main reads
 *  its target as the call arrives (before the local kill below), and its result
 *  only matters when it needs the user, which endRemoteAndReport shows. Best-
 *  effort: even if the End exec cannot be dispatched, the local tab still
 *  closes (the remote at worst detaches, exactly the pre-enhancement path). */
export async function endRemoteAndClose(sessionId: string): Promise<void> {
  const kept = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  if (kept?.remoteVia === 'helper') { await endKeptAndClose(sessionId); return }
  endRemoteAndReport(sessionId, sessionId)
  // SSH Persistent (Phase 1 lifecycle): the remote is being ended, so drop any
  // left-running registry entry for this id — it must never be offered for
  // reattach again. No-op when the id was never registered (the common case:
  // ending a LIVE session that was never left running), and then the End path is
  // untouched — only a real registry change triggers the durable flush below.
  const hadEntry = useDetachedRemotesStore.getState().entries.some((e) => e.sessionId === sessionId)
  useDetachedRemotesStore.getState().remove(sessionId)
  killSessionPty(sessionId)
  forgetSessionBrowserProfile(sessionId)
  useSessionStore.getState().removeSession(sessionId)
  useSshCloseStore.getState().clear()
  if (hadEntry) void persistSessionState()
}

/**
 * End for a session the session helper keeps (2.1.3-beta.19 section 1.2):
 * main ends it over a link of its own (term.end, then its folder), the open
 * tab's or, with none, the one its machine keeps; then the tab closes. One
 * that was not ended (its machine did not answer) is left running and
 * recorded as such, so it is still offered, and End can be tried again.
 */
async function endKeptAndClose(sessionId: string): Promise<void> {
  const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  let ended = false
  try {
    const r = await window.electronAPI?.machines?.remote?.endTab?.(sessionId, session?.remoteDid)
    ended = r?.ok === true
  } catch {
    ended = false
  }
  const registry = useDetachedRemotesStore.getState()
  registry.remove(sessionId)
  if (!ended) {
    const entry = buildDetachedRemote(session, Date.now())
    if (entry) registry.add(entry)
  }
  killSessionPty(sessionId)
  forgetSessionBrowserProfile(sessionId)
  useSessionStore.getState().removeSession(sessionId)
  useSshCloseStore.getState().clear()
  void persistSessionState()
}

/** "Leave running": detach only — the remote tmux session survives for a later
 *  reattach. Identical to a plain close (which, for a live SSH PTY, detaches),
 *  plus SSH Persistent (Phase 1): record the detached remote in the persisted
 *  registry BEFORE teardown so the resume surface can later offer to reattach it.
 *  Launching the config again always starts new; main reads this registry's
 *  entries to end (ssh:endRemote) or to read as cards (cards-note.ts) the session left there.
 *  2.1.3-beta.19: a session the session helper keeps is recorded with mux
 *  'helper' and its machine; the close lets go of it (main's kill, no end). */
export function leaveRunningAndClose(sessionId: string): void {
  // Capture the entry while the session is still in the store. Non-SSH / config-
  // less sessions yield null (buildDetachedRemote guards), so this is a no-op for
  // anything that has nothing to reattach.
  const session = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  const entry = buildDetachedRemote(session, Date.now())
  if (entry) useDetachedRemotesStore.getState().add(entry)
  killSessionPty(sessionId)
  forgetSessionBrowserProfile(sessionId)
  useSessionStore.getState().removeSession(sessionId)
  useSshCloseStore.getState().clear()
  // Persist immediately so the entry survives an app restart even if the app is
  // closed before the debounced session autosave fires (best-effort).
  if (entry) void persistSessionState()
}
