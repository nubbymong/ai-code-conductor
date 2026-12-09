import React, { useEffect, useState } from 'react'
import { SERVICE_ID } from '../../shared/service-health'
import type { DiagnosticsSnapshot, ServiceHealth } from '../../shared/service-health'
import { cardsNeedingYou } from './services/servicesModel'
import type { HelperCardModel } from './services/servicesModel'
import { useHelperCards } from './services/useHelperCards'

type Tone = 'green' | 'amber' | 'red' | 'grey'

// Severity ordering: higher = worse. Used by worst() to pick the row the pill
// speaks for, across every row the service registry lists. A stopped row is
// one that is switched off (or simply not in use), which is not an alarm: it
// ranks below a running one, so it decides the pill only when every row is
// stopped.
const STATE_SEVERITY: Record<string, number> = {
  stopped: 0,
  listening: 1,
  starting: 2,
  restarting: 3,
  degraded: 4,
  crashed: 5,
}

type Reading = { tone: Tone; word: string | null; tip: string }

/** What the pill says: the services' worst row, and where that is well (green)
 *  or off (grey) a helper card that needs the user turns it amber, with no
 *  word (Services v3 draws the dot alone) and the card's state in the tip.
 *  A service that is worse (amber with its own word, or red) decides it. */
function worst(services: ServiceHealth[], needing: readonly HelperCardModel[] = []): Reading {
  const r = worstService(services)
  if (needing.length === 0 || r.tone === 'amber' || r.tone === 'red') return r
  return { tone: 'amber', word: null, tip: needing.map((c) => `${c.name}: ${c.state.word}`).join(', ') }
}

function worstService(services: ServiceHealth[]): Reading {
  if (!services.length) return { tone: 'grey', word: null, tip: 'Services: unknown' }

  // Pick the row with the highest severity across ALL rows. Falls back to the
  // first of them when severities are tied (e.g. all listening = green).
  const s = services.reduce((a, b) =>
    (STATE_SEVERITY[b.state] ?? 0) > (STATE_SEVERITY[a.state] ?? 0) ? b : a
  )

  const tip = `${s.label}: ${s.host} ${s.state}${s.port ? ' :' + s.port : ''} - ${s.inFlight} in-flight`
  switch (s.state) {
    case 'listening':
      return { tone: 'green', word: null, tip }
    case 'crashed':
      return { tone: 'red', word: 'Down', tip }
    case 'stopped':
      // Only reached when every row is stopped.
      return { tone: 'grey', word: null, tip: `${s.label}: off` }
    // A row that is coming up says so. It is not degraded: at every launch the
    // utility processes and the MCP server take a moment to start.
    case 'starting':
      return { tone: 'amber', word: 'Starting', tip }
    case 'restarting':
      return { tone: 'amber', word: 'Restarting', tip }
    default:
      // degraded (and any state this pill does not know)
      return {
        tone: 'amber',
        word: s.host === 'in-process-fallback' ? 'Fallback' : 'Degraded',
        tip,
      }
  }
}

const DOT: Record<Tone, string> = {
  green: 'bg-green',
  amber: 'bg-yellow',
  red: 'bg-red',
  grey: 'bg-overlay0',
}
/** planning #567 (mockup v7): a cap that is not well is tinted in its tone
 *  and says its word in it (styles.css .cap-part[data-tone]). */
const TONE: Record<Tone, string | undefined> = {
  green: undefined,
  amber: 'warn',
  red: 'down',
  grey: undefined,
}

interface Props {
  open: boolean
  onOpen: () => void
}

export default function ConductorHealthPill({ open, onOpen }: Props) {
  const [snap, setSnap] = useState<DiagnosticsSnapshot | null>(null)

  useEffect(() => {
    let active = true
    window.electronAPI.serviceHealth.get().then((s) => {
      if (active) setSnap(s)
    })
    const unsub = window.electronAPI.serviceHealth.onUpdate((s) => setSnap(s))
    return () => {
      active = false
      unsub()
    }
  }, [])

  // A helper that needs the user, read as the overlay reads it; none until
  // the services are, so a start-up read cannot colour the pill alone.
  const cards = useHelperCards(open, snap?.services.find((s) => s.id === SERVICE_ID.helper))
  const w = worst(snap?.services ?? [], snap ? cardsNeedingYou(cards) : [])

  return (
    <button
      type="button"
      onClick={onOpen}
      data-conductor-pill
      className="cap titlebar-no-drag"
      title={w.tip}
      aria-expanded={open}
      aria-label="Services health and PTY integrity diagnostics"
    >
      <span className="cap-part" data-tone={TONE[w.tone]}>
        <span className={`cap-dot rounded-full ${DOT[w.tone]}`} />
        <span>Services</span>
        {w.word && <span className="cap-word">{w.word}</span>}
      </span>
    </button>
  )
}
