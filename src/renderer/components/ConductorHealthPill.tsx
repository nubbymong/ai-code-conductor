import React, { useEffect, useMemo, useState } from 'react'
import { SERVICE_ID } from '../../shared/service-health'
import type { DiagnosticsSnapshot } from '../../shared/service-health'
import { useHelperCards } from './services/useHelperCards'
import { CapWord } from './ui/Cap'
import { sayLastHang } from '../lib/hang-notice'
import { SLOW_WORD, nextSeen, requestFreezesFocus, requestWeekFocus, seenOf } from '../lib/week-raise'
import { slowReason } from '../lib/services-slow'
import { WRONG_HOLD_MS, holdWrong, isWrongRow, worstService, type Tone } from '../lib/services-reading'
import { useSessionStore } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { usePasteHintStore } from '../stores/pasteHintStore'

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
  // When the snapshot came in, and the moment Slow was last judged at (Date.now() time).
  const [clock, setClock] = useState(() => Date.now())

  useEffect(() => {
    let active = true
    window.electronAPI.serviceHealth.get().then((s) => {
      if (active) { setSnap(s); setClock(Date.now()) }
    })
    const unsub = window.electronAPI.serviceHealth.onUpdate((s) => { setSnap(s); setClock(Date.now()) })
    return () => {
      active = false
      unsub()
    }
  }, [])

  // 2.1.3-beta.37 (crash recovery phase 1): the last run's hang, on every
  // build, is said once in the active tab's toast, with Copy report; with no
  // tab on show it waits for the first one, so this also runs when the active
  // tab changes. (A freeze of this run is not a toast: Services says Slow, below.)
  const activeId = useSessionStore((s) => s.activeSessionId)
  useEffect(() => {
    const deps = {
      activeSessionId: () => useSessionStore.getState().activeSessionId,
      notify: (id: string, notice: Parameters<ReturnType<typeof usePasteHintStore.getState>['notify']>[1]) => usePasteHintStore.getState().notify(id, notice),
      copy: (text: string) => { void navigator.clipboard?.writeText(text).catch(() => { /* the clipboard refused */ }) },
    }
    sayLastHang(snap, deps)
  }, [snap, activeId])

  // The helper cards, read as the overlay reads them and kept as the latest
  // (the machine part of the title bar and Ask Conductor read them from there).
  useHelperCards(open, snap?.services.find((s) => s.id === SERVICE_ID.helper))

  // 2.1.3-beta.40: Slow, one word with two reasons (lib/services-slow.ts), never a toast.
  //  - Slow now (STAT40; every build): a freeze of 20 s, or three of 5 s within 10 min. It holds
  //    for 10 min after the last of them, and the one timeout below judges it again at that time.
  //  - A cause that keeps coming back (FRZ40 PR 4; the snapshot's `raise`, betas only), said
  //    until Services is opened, once per cause.
  // Slow now wins. A state of its own that is worse (Down, Degraded, Fallback) decides first.
  // Opening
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
  const reason = slowReason(snap, settingsLoaded ? new Set(seen) : null, clock)

  // 2.1.3-beta.40 (the title bar's news rule, T2): a service that is down, degraded or on fallback
  // is said only after 10 s of it, with one timeout armed on entering it and cleared on leaving it.
  // A service that comes back by itself is not news. Starting and Restarting never wait.
  const services = snap?.services ?? []
  const wrong = services.some(isWrongRow)
  const [wrongLong, setWrongLong] = useState(false)
  useEffect(() => {
    if (!wrong) { setWrongLong(false); return }
    const t = setTimeout(() => setWrongLong(true), WRONG_HOLD_MS)
    return () => clearTimeout(t)
  }, [wrong])
  // Slow now is a state and is said while Services is open too; a raised cause is news that opening Services
  // marks as seen, so it is not said then.
  const says = reason !== null && (reason.why === 'now' || !open)
  const w = worstService(wrong && !wrongLong ? holdWrong(services) : services, says)
  const slow = says && w.word === SLOW_WORD
  // The one timeout of slow now: at its end, and only while it is slow (open or shut: it is judged
  // again then, so the word is right when Services is shut). It judges again then.
  const until = reason?.why === 'now' ? reason.until : null
  useEffect(() => {
    if (until === null) return
    const t = setTimeout(() => setClock(Math.max(Date.now(), until)), Math.max(1, until - Date.now()))
    return () => clearTimeout(t)
  }, [until])

  return (
    <button
      type="button"
      ref={buttonRef}
      onClick={() => {
        // Opened from Slow: Services opens in Advanced, at Freezes today for a slow freeze and at
        // This week for a raised cause. A press that closes it asks it nothing.
        if (slow && !open) { if (reason.why === 'now') requestFreezesFocus(); else requestWeekFocus() }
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
