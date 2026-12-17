import React, { useEffect, useMemo, useState } from 'react'
import { SERVICE_ID } from '../../shared/service-health'
import type { DiagnosticsSnapshot, ServiceHealth } from '../../shared/service-health'
import { serviceState } from './services/servicesModel'
import { useHelperCards } from './services/useHelperCards'
import { CapWord } from './ui/Cap'
import { sayNewFreezes } from '../lib/freeze-toast'
import { sayLastHang } from '../lib/hang-notice'
import { SLOW_TIP, SLOW_WORD, nextSeen, requestWeekFocus, seenOf, unseenRaise } from '../lib/week-raise'
import { useSessionStore } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { usePasteHintStore } from '../stores/pasteHintStore'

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

/** The pill's hover: its state in a word or two, in the overlay's own words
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

/** What the pill says: the services' worst row. A helper card that needs the
 *  user is not the pill's to say (2.1.3-beta.40, the title bar's session rule):
 *  the machine part leads this group while a session of the user's is open on
 *  that machine, and the card says it in the overlay either way. */
function worstService(services: ServiceHealth[]): Reading {
  if (!services.length) return { tone: 'grey', word: null, tip: SERVICES_TIP.unknown }

  // A row that wakes on demand is not news while it sleeps or is coming up
  // for a read (2.1.3-beta.39): it never makes the pill amber for starting,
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
  switch (s.state) {
    case 'listening':
      return { tone: 'green', word: null, tip: SERVICES_TIP.allRunning }
    case 'crashed':
      return { tone: 'red', word: 'Down', tip }
    case 'stopped':
      // Only reached when every row is stopped.
      return { tone: 'grey', word: null, tip: SERVICES_TIP.off }
    // A row that is coming up says so. It is not degraded: at every launch the
    // utility processes and the MCP server take a moment to start.
    case 'starting':
      return { tone: 'amber', word: 'Starting', tip }
    case 'restarting':
      return { tone: 'amber', word: 'Restarting', tip }
    default: {
      // degraded (and any state this pill does not know). A hooks gateway
      // that fell back into the app says so, and its hover in the same word.
      const fallback = s.host === 'in-process-fallback'
      return {
        tone: 'amber',
        word: fallback ? 'Fallback' : 'Degraded',
        tip: fallback ? SERVICES_TIP.state('fallback') : tip,
      }
    }
  }
}

const DOT: Record<Tone, string> = {
  green: 'bg-green',
  amber: 'bg-yellow',
  red: 'bg-red',
  grey: 'bg-overlay0',
}
/** Mockup v7: a cap that is not well is tinted in its tone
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
  /** The pill itself, so the overlay can give focus back to it on Escape. */
  buttonRef?: React.Ref<HTMLButtonElement>
}

/**
 * The Services part of the title bar's AI Code Conductor group (2.1.3-beta.33
 * lane V3; the approved mockup v8: [AICC logo | Services | Sentinel], one
 * capsule, as the Claude group is). It opens the Services overlay.
 */
export default function ConductorHealthPill({ open, onOpen, buttonRef }: Props) {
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

  // 2.1.3-beta.34 (freeze tracking): a new freeze of 5 s or more is said in
  // the active tab's toast, with Copy report (betas: main lists none on a
  // stable build). This pill is always mounted and always has the snapshot.
  //
  // 2.1.3-beta.37 (crash recovery phase 1): the last run's hang, on every
  // build, is said once the same way; with no tab on show it waits for the
  // first one, so this also runs when the active tab changes.
  const activeId = useSessionStore((s) => s.activeSessionId)
  useEffect(() => {
    const deps = {
      activeSessionId: () => useSessionStore.getState().activeSessionId,
      notify: (id: string, notice: Parameters<ReturnType<typeof usePasteHintStore.getState>['notify']>[1]) => usePasteHintStore.getState().notify(id, notice),
      copy: (text: string) => { void navigator.clipboard?.writeText(text).catch(() => { /* the clipboard refused */ }) },
    }
    sayNewFreezes(snap, deps)
    sayLastHang(snap, deps)
  }, [snap, activeId])

  // The helper cards, read as the overlay reads them and kept as the latest
  // (the machine part of the title bar and Ask Conductor read them from there).
  useHelperCards(open, snap?.services.find((s) => s.id === SERVICE_ID.helper))
  const w0 = worstService(snap?.services ?? [])

  // 2.1.3-beta.40 (FRZ40 PR 4): a cause that keeps coming back (the snapshot's
  // `raise`, betas only) says Slow in amber until Services is opened, once per
  // cause; a state of its own that is worse (amber with a word, red) decides
  // first. Never a toast. Opening
  // Services (and a snapshot that comes in while it is open) marks every raised
  // cause seen, in the settings (servicesWeekSeen), so a restart does not say it
  // again; a cause that has left the raise is dropped from the list, so a return
  // is said again. Nothing is said before the settings are loaded.
  const settingsLoaded = useSettingsStore((s) => s.isLoaded)
  const savedSeen = useSettingsStore((s) => s.settings.servicesWeekSeen)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const seen = useMemo(() => seenOf(savedSeen), [savedSeen])
  useEffect(() => {
    if (!settingsLoaded) return
    const next = nextSeen(seen, snap, open)
    if (next) void updateSettings({ servicesWeekSeen: next })
  }, [settingsLoaded, seen, snap, open, updateSettings])
  const unseen = settingsLoaded ? unseenRaise(snap, new Set(seen)) : []
  const slow = !open && unseen.length > 0 && w0.tone !== 'amber' && w0.tone !== 'red'
  const w: Reading = slow ? { tone: 'amber', word: SLOW_WORD, tip: SLOW_TIP } : w0

  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={() => {
        // Opened from a raise (the part says Slow): Services opens in Advanced at This week.
        if (!open && slow) requestWeekFocus()
        onOpen()
      }}
      data-conductor-pill
      className="cap-part titlebar-no-drag"
      data-tone={TONE[w.tone]}
      title={w.tip}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label="Services"
    >
      <span className={`cap-dot rounded-full ${DOT[w.tone]}`} />
      <span>Services</span>
      <CapWord word={w.word} />
    </button>
  )
}
