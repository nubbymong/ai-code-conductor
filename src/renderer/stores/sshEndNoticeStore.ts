import { create } from 'zustand'
import { readSshEndRemoteResult } from '../../shared/ssh-end-result'
import { manualContainerStopCommand } from '../../shared/container-command'
import { tmuxExactTarget } from '../../shared/ssh-tmux-persistence'
import { randomId } from '../../shared/id'

// The one End outcome the user has to act on (live T24, 2026-09-25): the
// remote session was ended, but Claude may still be running inside a rootful
// container, because sudo could not run the container engine without a
// password and none was saved in the config when the session started. Every
// End call in the renderer goes through endRemoteAndReport, so the notice is
// raised in ONE place and shown by ONE surface (SshEndNoticeDialog),
// whichever action ended the session.

export interface SshEndNotice {
  id: string
  /** The SSH host the End exec dialled, when it can be shown as one plain
   *  token (readSshEndRemoteResult); absent, the notice says "the SSH host". */
  host?: string
  /** The validated container name. */
  container: string
  /** The command that stops this session's Claude in that container, run on
   *  the host: built here from the session id and the validated name only. */
  command: string
  /** Absent: a container's sudo (above). */
  kind?: 'container'
}

/**
 * 2.1.3-beta.40 (lane LEG39, PR 6, review round 1): a session an earlier build
 * left running under tmux, which Remove of its Remote Resumable card could not
 * end (the machine was not reached, or is not one added to the app, or the
 * config no longer reaches it). The card goes either way; this says the
 * session may still run, and the command that ends it by hand.
 */
export interface SshTmuxEndNotice {
  id: string
  kind: 'tmux'
  /** `user@host` as the entry recorded it, shown as text only. */
  host: string
  /** `tmux kill-session` on the session's exact target (shared/ssh-tmux-persistence.ts), built from the session id only. */
  command: string
}

export type SshEndNoticeAny = SshEndNotice | SshTmuxEndNotice

interface SshEndNoticeState {
  /** Oldest first; the dialog shows the first. */
  notices: SshEndNoticeAny[]
  show: (n: SshEndNoticeAny) => void
  dismiss: () => void
}

/** How long each notice ignores Escape and its own buttons after it appears
 *  (SshEndNoticeDialog). It opens 1 to 20 seconds after the tab closed,
 *  usually while the user is typing somewhere else, so a keystroke or a click
 *  meant for that must not dismiss it unread. */
export const SSH_END_NOTICE_ARM_MS = 800

export const useSshEndNoticeStore = create<SshEndNoticeState>((set) => ({
  notices: [],
  show: (n) => set((s) => ({ notices: [...s.notices, n] })),
  dismiss: () => set((s) => ({ notices: s.notices.slice(1) })),
}))

/** Where a left-running session was recorded (its Remote Resumable entry's user and host): given by Remove of its card only. */
export interface LeftRunning { host: string; username: string }

/**
 * Read what End did and, for 'container-needs-sudo', queue the notice. Every
 * other outcome, and any result that fails validation, shows nothing: End has
 * always been best-effort and silent when it finishes normally.
 */
export function reportSshEndResult(sessionId: string, result: unknown, left?: LeftRunning): void {
  const r = readSshEndRemoteResult(result)
  // A left-running session that End did not end (the call named it): the one case where 'failed' and 'no-target' are
  // shown. For any other End they show nothing (a tab the helper holds has nothing to end; its answer is 'no-target').
  if (left && (r?.outcome === 'failed' || r?.outcome === 'no-target')) {
    useSshEndNoticeStore.getState().show({
      id: randomId(),
      kind: 'tmux',
      host: `${left.username}@${left.host}`,
      command: `tmux kill-session -t ${tmuxExactTarget(sessionId)}`,
    })
    return
  }
  if (!r || r.outcome !== 'container-needs-sudo' || !r.container) return
  const command = manualContainerStopCommand(sessionId, r.container.engine, r.container.name)
  if (!command) return
  useSshEndNoticeStore.getState().show({
    id: randomId(),
    ...(r.container.host !== undefined ? { host: r.container.host } : {}),
    container: r.container.name,
    command,
  })
}

/**
 * Ask main to END a remote session, and report the outcome when it arrives.
 * Callers do not wait for it before tearing the local session down: main reads
 * the End target the moment the call arrives, and one renderer's IPC messages
 * reach main in order, so a local kill sent after this cannot lose it. That
 * is why every caller runs this BEFORE its pty kill (and before dropping a
 * resume entry): the order is the contract. Never throws (no preload in tests
 * or early boot, or a failed invoke).
 */
export function endRemoteAndReport(sessionId: string, target: string | { sessionId: string; configId?: string }, left?: LeftRunning): void {
  try {
    const pending = window.electronAPI?.ssh?.endRemote?.(target)
    void Promise.resolve(pending).then((r) => reportSshEndResult(sessionId, r, left)).catch(() => {})
  } catch {
    /* preload not available: the caller still closes */
  }
}
