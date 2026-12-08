/**
 * What a session card says of its session (planning #567; 2.1.3-beta.32 lane
 * L16): its one state and where it runs, as the approved "Sidebar session
 * cards" mockup v7 draws them. Pure, so the card and its tests read the same
 * rules.
 */
import type { Session } from '../../stores/sessionStore'
import type { CardConn, CardState } from './Badges'
import { resolveTransportBadge } from './transportBadge'

/**
 * One state at a time, the worst first (mockup v7 R.RANK): an error, the
 * Watchdog giving up and a lost connection outrank needs you, and an ended
 * process does too; needs you outranks a Watchdog retry; then working,
 * asleep, idle. Needs you outranks working and asleep (attention > active >
 * sleep, owner call 2026-08-27).
 */
export function cardStateOf(
  session: Pick<Session, 'status' | 'ptyExited' | 'watchdog'>,
  flags: { needsAttention: boolean; working: boolean; asleep: boolean },
): CardState {
  if (session.status === 'error') return 'error'
  if (session.watchdog?.gaveUp) return 'gaveup'
  if (session.status === 'disconnected') return 'disconnected'
  if (session.ptyExited) return 'ended'
  if (flags.needsAttention) return 'waiting'
  if (session.watchdog && session.watchdog.status !== 'monitoring') return 'retry'
  if (flags.working) return 'working'
  if (flags.asleep) return 'sleeping'
  return 'idle'
}

/** Where the session runs, as the state pill marks it. A live card reads the
 *  remote's REPORTED wrap (sshTmuxPersistent) or the helper's hold, not the
 *  config's intent; a container is its own transport, before either. */
export function cardConnOf(session: Pick<Session, 'sessionType' | 'sshConfig' | 'sshTmuxPersistent' | 'remoteVia'>): CardConn {
  const kind = resolveTransportBadge({
    isSsh: session.sessionType === 'ssh',
    ssh: session.sshConfig,
    persistent: session.sshTmuxPersistent === true || session.remoteVia === 'helper',
  })
  if (kind === 'container') return 'box'
  if (kind === 'ssh') return 'ssh'
  if (kind === 'persistent') return session.remoteVia === 'helper' ? 'helper' : 'tmux'
  return 'local'
}
