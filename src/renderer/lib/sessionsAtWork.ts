/**
 * 2.1.3-beta.42 (#787): which sessions the window draws working, told to main.
 *
 * Vision's browser starts at an agent's first vision call and ends when nothing
 * needs it (src/main/vision-switch.ts). A page an agent opened holds it while the
 * session that opened it is AT WORK, and at work is what the session list shows:
 * the card's working mark (components/sidebar/SessionRow.tsx). That mark is read
 * here, in the window, from the same stores and by the same rule (cardWorking,
 * then cardStateOf's ranking: an error, an end, a lost link, a retry or a question
 * for you outranks it), for every session alike, on this computer or on another
 * machine: the list is the same for both.
 *
 * Only a session holding a page counts in main, and only an agent's session can
 * hold one (its vision calls are its agent's), so the card's agent test is not
 * asked here: a Terminal only tab is never at work.
 *
 * Sent one way (vision.sessionsAtWork) when the list changes, never the same list
 * twice, and once at the start, so a window that loads again says it afresh.
 */
import type { Session } from '../stores/sessionStore'
import { useSessionStore } from '../stores/sessionStore'
import { useActiveStore } from '../stores/activeStore'
import { isAsleep, useSleepStore } from '../stores/sleepStore'
import { cardStateOf, cardWorking } from '../components/sidebar/cardState'

/** What the list is read from, besides the sessions themselves. */
export interface AtWorkReads {
  /** Working by its output and its turn, sub-flows running or things running (stores/activeStore.ts: activeIds, subflowIds and running). */
  moving: ReadonlySet<string>
  /** Sessions with something running, which never read as asleep (stores/activeStore.ts `running`). */
  running?: ReadonlySet<string>
  /** The Watchdog's silence, from when (stores/sleepStore.ts). */
  silentSince: Readonly<Record<string, number>>
  /** When a question for you was dismissed (stores/sleepStore.ts). */
  dismissedAt: Readonly<Record<string, number>>
}

type AtWorkSession = Pick<Session, 'id' | 'status' | 'ptyExited' | 'watchdog' | 'needsAttention' | 'shellOnly'>

/** The ids of the sessions the list draws working now, in the list's order. */
export function sessionsAtWorkOf(sessions: readonly AtWorkSession[], reads: AtWorkReads, now: number): string[] {
  const out: string[] = []
  for (const s of sessions) {
    if (s.shellOnly === true) continue
    const needsAttention = s.needsAttention === true
    const asleep = isAsleep({ silentSince: reads.silentSince[s.id], dismissedAt: reads.dismissedAt[s.id], needsAttention, running: reads.running?.has(s.id), now })
    const working = cardWorking({ agent: true, outputMoving: reads.moving.has(s.id), asleep, needsAttention })
    if (cardStateOf(s, { needsAttention, working, asleep }) === 'working') out.push(s.id)
  }
  return out
}

let started = false
let lastSent: string | null = null
let unsubs: Array<() => void> = []

/** Starts telling main (App.tsx, beside the card's own active listeners). Once only. */
export function setupSessionsAtWorkPush(): () => void {
  if (started) return teardownSessionsAtWorkPush
  const send = window.electronAPI?.vision?.sessionsAtWork
  if (typeof send !== 'function') return teardownSessionsAtWorkPush
  started = true
  const push = (): void => {
    const active = useActiveStore.getState()
    const sleep = useSleepStore.getState()
    const running = new Set<string>(Object.keys(active.running))
    const moving = new Set<string>([...active.activeIds, ...active.subflowIds, ...running])
    const ids = sessionsAtWorkOf(useSessionStore.getState().sessions, { moving, running, silentSince: sleep.silentSince, dismissedAt: sleep.attentionDismissedAt }, Date.now())
    // Newline joins: a session id never holds one, so two lists never meet on one key.
    const key = [...ids].sort().join('\n')
    if (key === lastSent) return
    lastSent = key
    try { send(ids) } catch { /* main gone mid-teardown: the next change says it again */ }
  }
  push()
  unsubs = [useActiveStore.subscribe(push), useSleepStore.subscribe(push), useSessionStore.subscribe(push)]
  return teardownSessionsAtWorkPush
}

/** Stops telling main (tests, teardown). */
export function teardownSessionsAtWorkPush(): void {
  for (const off of unsubs) { try { off() } catch { /* already gone */ } }
  unsubs = []
  started = false
  lastSent = null
}
