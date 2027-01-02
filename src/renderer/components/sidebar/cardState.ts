/**
 * What a session card says of its session (2.1.3-beta.32 lane
 * L16): its one state and where it runs, as the approved "Sidebar session
 * cards" mockup v7 draws them. Pure, so the card and its tests read the same
 * rules.
 */
import type { RunningCount } from '../../../shared/hook-types'
import type { Session } from '../../stores/sessionStore'
import { CARD_ALERTS, type CardConn, type CardState, type GroupFlags } from './Badges'
import { configIsPersistent, resolveTransportBadge } from './transportBadge'

/**
 * Whether a card draws its session working (owner call 2026-08-27; D52): an
 * agent session that works (stores/activeStore.ts), or that still runs agents, shells or watchers,
 * that is neither asleep nor asking for you. A still state (#555). The one rule: the
 * card (SessionRow) and the list of sessions the window tells main it draws
 * working (lib/sessionsAtWork.ts, which keeps Vision's browser for a page such
 * a session holds, 2.1.3-beta.42 #787) both read it, then rank it with
 * cardStateOf below.
 */
export function cardWorking(input: { agent: boolean; outputMoving: boolean; asleep: boolean; needsAttention: boolean }): boolean {
  return input.agent && input.outputMoving && !input.asleep && !input.needsAttention
}

/** The colour of a card's context bar for the share shown (a whole percent). */
export function cardMeterClass(pct: number): string {
  if (pct > 85) return 'meter-danger'
  if (pct >= 70) return 'meter-warn'
  return 'meter-neutral'
}

/** The most a card's count of what runs says (2.1.3-beta.44): the events another machine keeps list no more. A count
 *  that is the screen's own total (`whole`) is shown as it is. */
export const RUN_SHOWN_MAX = 16

/** What a card says of what its session runs: the number, and the words its hover and its pill say. */
export interface CardRun { n: number; words: string }

/** The count and words for what a session runs (stores/activeStore.ts `running`); none where nothing does.
 *  `shellCalled`: what the session's assistant calls a shell it keeps running (its descriptor's). */
export function cardRunOf(count: RunningCount | undefined, shellCalled = 'shell'): CardRun | undefined {
  if (!count) return undefined
  const most = count.whole ? Number.MAX_SAFE_INTEGER : RUN_SHOWN_MAX
  // What no kind is known for is a background task.
  const kinds: Array<[number, string]> = [[count.agents, 'agent'], [count.shells, shellCalled], [count.watchers, 'watcher'], [count.tasks ?? 0, 'background task']]
  const said = kinds.filter(([n]) => n > 0).map(([n, kind]) => `${Math.min(n, most)} ${kind}${n === 1 ? '' : 's'}`)
  const last = said.pop()
  if (last === undefined) return undefined
  return { n: Math.min(kinds.reduce((sum, [n]) => sum + n, 0), most), words: `${said.length ? `${said.join(', ')} and ${last}` : last} running` }
}

/**
 * Whether a session's card, its tab and its group heading say it needs you:
 * a question nobody has answered always does (#861); a turn that only waits for
 * its next prompt, until its tab is looked at.
 */
export function attentionShown(session: Pick<Session, 'needsAttention' | 'openQuestion'>, lookedAt: boolean): boolean {
  return session.needsAttention === true && (session.openQuestion === true || !lookedAt)
}

/**
 * One state at a time, the worst first (mockup v7 R.RANK): an error, the
 * Watchdog giving up and a lost connection outrank needs you, and an ended
 * process does too; needs you outranks a Watchdog retry; then working,
 * asleep, idle. Needs you outranks working and asleep (attention > active >
 * sleep, owner call 2026-08-27).
 */
export function cardStateOf(
  session: Pick<Session, 'status' | 'ptyExited' | 'watchdog'>,
  flags: { needsAttention: boolean; working: boolean; asleep: boolean; notSetUp?: boolean },
): CardState {
  if (session.status === 'error') return 'error'
  if (session.watchdog?.gaveUp) return 'gaveup'
  if (session.status === 'disconnected') return 'disconnected'
  // A tab of a machine that is not set up never started anything: it says that, not that something ended.
  if (session.ptyExited) return flags.notSetUp ? 'notset' : 'ended'
  if (flags.needsAttention) return 'waiting'
  if (session.watchdog && session.watchdog.status !== 'monitoring') return 'retry'
  if (flags.working) return 'working'
  if (flags.asleep) return 'sleeping'
  return 'idle'
}

/** Where the session runs, as the state pill marks it. A live card reads the
 *  remote's REPORTED wrap (sshTmuxPersistent) or the helper's hold, not the
 *  config's intent; a container is its own transport, before either. SSH
 *  Persistent meant and not kept on its machine is its own mark (mockup v7
 *  'unkept'): the helper said its machine does not keep it (remoteNotKept),
 *  or the remote reported it runs outside tmux. Until the remote reports, a
 *  tab is plain SSH, so one starting never reads unkept. */
export function cardConnOf(session: Pick<Session, 'sessionType' | 'sshConfig' | 'sshTmuxPersistent' | 'remoteVia' | 'remoteNotKept'>): CardConn {
  const kind = resolveTransportBadge({
    isSsh: session.sessionType === 'ssh',
    ssh: session.sshConfig,
    persistent: session.sshTmuxPersistent === true || session.remoteVia === 'helper',
  })
  if (kind === 'container') return 'box'
  if (kind === 'ssh') return configIsPersistent(session.sshConfig) && (session.remoteNotKept === true || session.sshTmuxPersistent === false) ? 'unkept' : 'ssh'
  if (kind === 'persistent') return session.remoteVia === 'helper' ? 'helper' : 'tmux'
  return 'local'
}

/** The alerts, the worst first (mockup v7 R.worst). */
const ALERT_RANK: readonly CardState[] = ['error', 'gaveup', 'disconnected', 'retry']

/**
 * What a closed heading says of the cards it holds (mockup v7 tallyFrame):
 * how many need you, how many carry an alert, and the worst alert.
 */
export function groupFlagsOf(states: readonly CardState[]): GroupFlags {
  const alerts = states.filter((s) => CARD_ALERTS.has(s))
  return {
    need: states.filter((s) => s === 'waiting').length,
    alert: alerts.length,
    worst: ALERT_RANK.find((s) => alerts.includes(s)),
  }
}
