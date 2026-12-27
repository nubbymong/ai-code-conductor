/**
 * What the Services part of the title bar says for the services' rows: a tone, a
 * word for any state that is not well, and a hover in the same word. Pure: the
 * part (components/ConductorHealthPill.tsx) draws it. 2.1.3-beta.40 moved it
 * here from that file so that where Slow ranks has a test of its own.
 */
import type { ServiceHealth } from '../../shared/service-health'
import { serviceState } from '../components/services/servicesModel'
import { SLOW_TIP, SLOW_WORD } from './services-slow'

export type Tone = 'green' | 'amber' | 'red' | 'grey'
export type Reading = { tone: Tone; word: string | null; tip: string }

// Severity ordering: higher = worse. Used by worstService to pick the row the part
// speaks for, across every row the service registry lists. A stopped row is one
// that is switched off (or simply not in use), which is not an alarm: it ranks
// below a running one, so it decides the part only when every row is stopped.
const STATE_SEVERITY: Record<string, number> = {
  stopped: 0,
  listening: 1,
  starting: 2,
  restarting: 3,
  degraded: 4,
  // WAIT42 PR 4: a process that is up and says nothing is worse than a degraded one and better than one that is gone.
  'not-answering': 5,
  crashed: 6,
}

/** The part's hover: its state in a word or two, in the overlay's own words
 *  (services/servicesModel.ts serviceState), never a row's internals
 *  (2.1.3-beta.33 lane V3, the Fable review of beta.32, finding 21; the
 *  approved mockup v8 draws "Services: all running", "Services: degraded").
 *  The detail is in the overlay. */
export const SERVICES_TIP = {
  unknown: 'Services: unknown',
  allRunning: 'Services: all running',
  off: 'Services: off',
  state: (word: string) => `Services: ${word}`,
} as const

/** How long a service is down, degraded or on fallback before the part says so (2.1.3-beta.40, the
 *  title bar's "news" rule: a service that comes back by itself is not news). Starting and
 *  Restarting are not that: they never wait, and say what they always said. */
export const WRONG_HOLD_MS = 10_000

/** A row that is wrong: down, or degraded (which includes on fallback). */
export function isWrongRow(r: Pick<ServiceHealth, 'state'>): boolean {
  return r.state === 'crashed' || r.state === 'degraded'
}

/** The rows as they read while the wrong ones have not been wrong for WRONG_HOLD_MS: each as if it were running. */
export function holdWrong(services: ServiceHealth[]): ServiceHealth[] {
  return services.map((r) => (isWrongRow(r) ? { ...r, state: 'listening' } : r))
}

/** Whether a reading is news (2.1.3-beta.40, the title bar's fold): Down, Degraded, Fallback (each after the 10 s that make
 *  them news) and Slow. Starting and Restarting are states, never news: they stay in the fly-out and the dot. */
export function isServicesNews(reading: Pick<Reading, 'word'>): boolean {
  return reading.word === 'Down' || reading.word === 'Degraded' || reading.word === 'Fallback' || reading.word === NOT_ANSWERING_WORD || reading.word === SLOW_WORD
}

/** WAIT42 PR 4: a service that is up and says nothing. News at once: it is not held for WRONG_HOLD_MS (a process that hangs does not
 *  come back by itself the way a crash's restart does). */
export const NOT_ANSWERING_WORD = 'Not answering'

/** Whether a reading is the one before anything has been read (no snapshot yet, or the read failed): the fold's button is grey
 *  until Services has been read, and is green only for "read and well" (2.1.3-beta.40). */
export function isServicesUnread(reading: Pick<Reading, 'tone' | 'tip'>): boolean {
  return reading.tone === 'grey' && reading.tip === SERVICES_TIP.unknown
}

/** What the part says: the services' worst row, or Slow (`slow`: lib/services-slow.ts) where
 *  that ranks above it. Slow ranks below Down, Degraded and Fallback, which decide first, and
 *  above Starting, Restarting, running and off. Before the rows are read it says nothing. A
 *  helper card that needs the user is not the part's to say (2.1.3-beta.40, the title bar's
 *  session rule): the machine part leads this group while a session of the user's is open on
 *  that machine, and the card says it in the overlay either way. */
export function worstService(services: ServiceHealth[], slow = false): Reading {
  if (!services.length) return { tone: 'grey', word: null, tip: SERVICES_TIP.unknown }

  // A row that wakes on demand is not news while it sleeps or is coming up
  // for a read (2.1.3-beta.39): it never makes the part amber for starting,
  // and a sleeping one is not a stopped service. One that is degraded or has
  // crashed counts as any row. With nothing else to read, every row counts.
  const counted = services.filter((r) => !(r.onDemand === true && (r.state === 'stopped' || r.state === 'starting')))
  const rows = counted.length > 0 ? counted : services

  // Pick the row with the highest severity across ALL rows. Falls back to the
  // first of them when severities are tied (e.g. all listening = green).
  const s = rows.reduce((a, b) =>
    (STATE_SEVERITY[b.state] ?? 0) > (STATE_SEVERITY[a.state] ?? 0) ? b : a
  )

  const tip = SERVICES_TIP.state(serviceState(s).word)
  const slowReading: Reading = { tone: 'amber', word: SLOW_WORD, tip: SLOW_TIP }
  switch (s.state) {
    case 'listening':
      return slow ? slowReading : { tone: 'green', word: null, tip: SERVICES_TIP.allRunning }
    case 'crashed':
      return { tone: 'red', word: 'Down', tip }
    case 'not-answering':
      return { tone: 'amber', word: NOT_ANSWERING_WORD, tip }
    case 'stopped':
      // Only reached when every row is stopped.
      return slow ? slowReading : { tone: 'grey', word: null, tip: SERVICES_TIP.off }
    // A row that is coming up says so. It is not degraded: at every launch the
    // utility processes and the MCP server take a moment to start.
    case 'starting':
      return slow ? slowReading : { tone: 'amber', word: 'Starting', tip }
    case 'restarting':
      return slow ? slowReading : { tone: 'amber', word: 'Restarting', tip }
    case 'degraded':
      return degradedReading(s, tip)
    default: {
      // Every state has its case: a new one fails typecheck here. A row read from an older or newer main (a state this
      // part does not know) reads as degraded, as it always has.
      const unknown: never = s.state
      void unknown
      return degradedReading(s, tip)
    }
  }
}

/** Degraded, or Fallback for a hooks gateway that fell back into the app (its hover in the same word). */
function degradedReading(s: ServiceHealth, tip: string): Reading {
  const fallback = s.host === 'in-process-fallback'
  return {
    tone: 'amber',
    word: fallback ? 'Fallback' : 'Degraded',
    tip: fallback ? SERVICES_TIP.state('fallback') : tip,
  }
}
