import { useEffect, useMemo, useRef } from 'react'
import { SERVICE_ID } from '../../../shared/service-health'
import type { DiagnosticsSnapshot, ServiceHealth } from '../../../shared/service-health'
import { useHelperCards } from '../services/useHelperCards'
import { sayLastHang } from '../../lib/hang-notice'
import { SLOW_WORD, nextSeen, raiseOnShow, seenOf, unseenRaise } from '../../lib/week-raise'
import { slowReason } from '../../lib/services-slow'
import { WRONG_HOLD_MS, holdWrong, isWrongRow, worstService } from '../../lib/services-reading'
import { listenForLinkRetry } from '../../lib/linkRetry'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { usePasteHintStore } from '../../stores/pasteHintStore'
import { parentOfPartnerPtyId } from '../../../shared/multi-spawn-rule'
import { resetTitleStatus, useTitleStatusStore, type MachineNews, type SentinelNow } from '../../stores/titleStatusStore'
import { useMachineParts } from './useMachineParts'
import { useSentinelStore } from '../../stores/sentinelStore'
import { useAppMetaStore } from '../../stores/appMetaStore'
import { useSentinelInUse } from '../sentinel/SentinelDot'
import { isSentinelEnabled } from '../../../shared/sentinel-enabled'
import { sentinelDot } from '../../../shared/sentinel-result'
import { sentinelCheckFailed, sentinelNewsKeys, sentinelSeenOf } from '../../lib/sentinel-news'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the ONE place the title
 * bar's parts get what they read. Before the fold the Services part (ConductorHealthPill) held its own
 * subscriptions, its own helper-cards interval and its own timers; a part that can be folded away cannot keep
 * them, so they moved here, once, and stay with the bar however it is folded. Nothing is added: the reads, the
 * helper cards' one interval (60 s while Services is shut, 10.5 s while it is open) and the timers are the ones
 * the part held, counted by tests/unit/renderer/title-bar-statuses-idle.test.tsx.
 *
 * Carried here:
 *  - the diagnostics snapshot (get, then pushes);
 *  - the last run's hang, said once in the active tab's toast (hang-notice.ts);
 *  - the terminals out of step (their width), said in their tab's toast until they are in step again;
 *  - the helper cards, as Services reads them, kept as the latest (the machine part and Ask Conductor read them);
 *  - the raised causes the Services week line has shown (servicesWeekSeen);
 *  - T2, the wrong-hold timeout: a service that is down, degraded or on fallback is news only after 10 s of it;
 *  - T3, the one timeout of Slow now;
 *  - the machine part's words from main (listenForLinkRetry), and which machines they make news (T1);
 *  - the Sentinel part's reading and its news (T5), from the Sentinel store and what was seen (the app's meta).
 * The Services part's reading is worked out here and written to the store only when it changes, so a push that
 * is not news renders this feed and nothing else.
 */

const sameRow = (a: ServiceHealth | undefined, b: ServiceHealth | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

export const WIDTH_TOAST_ORIGIN = 'width'

/** Says in each tab of `ids` (terminals main could not bring into step) that its width is out of step, and takes it
 *  back from a tab no longer in them. A second terminal's is its tab's. `said`: the tabs told so far. It waits behind
 *  a line that needs an answer and never covers it. */
export function sayWidthsOutOfStep(ids: readonly string[] | undefined, said: Set<string>): void {
  const now = new Set((ids ?? []).map((id) => parentOfPartnerPtyId(id) ?? id))
  const store = usePasteHintStore.getState()
  for (const id of [...said]) if (!now.has(id)) { said.delete(id); store.resolve(id, WIDTH_TOAST_ORIGIN) }
  for (const id of now) {
    if (said.has(id)) continue
    said.add(id)
    store.notify(id, { text: 'This terminal\'s width is out of step.', hint: ['Restart puts it right.'], tone: 'error', ms: null, origin: WIDTH_TOAST_ORIGIN, behind: true })
  }
}

export function useTitleStatusFeed(servicesOpen: boolean): void {
  const snap = useTitleStatusStore((s) => s.snap)
  const clock = useTitleStatusStore((s) => s.clock)
  const wrongLong = useTitleStatusStore((s) => s.wrongLong)

  useEffect(() => {
    let active = true
    const health = window.electronAPI?.serviceHealth
    const take = (s: DiagnosticsSnapshot | null | undefined) => useTitleStatusStore.setState({ snap: s ?? null, clock: Date.now() })
    void Promise.resolve(health?.get?.()).then((s) => { if (active) take(s) }).catch(() => { /* not read this time */ })
    const unsub = health?.onUpdate?.((s) => take(s))
    return () => {
      active = false
      unsub?.()
      resetTitleStatus()
    }
  }, [])

  // Main's words on a tab's retry (a link on its way back, or given up), heard once for as long as the bar is.
  useEffect(() => listenForLinkRetry(), [])

  // 2.1.3-beta.37 (crash recovery phase 1): the last run's hang, on every build, is said once in the active tab's
  // toast, with Copy report; with no tab on show it waits for the first one, so this also runs when the active
  // tab changes. (A freeze of this run is not a toast: Services says Slow.)
  const activeId = useSessionStore((s) => s.activeSessionId)
  useEffect(() => {
    const deps = {
      activeSessionId: () => useSessionStore.getState().activeSessionId,
      notify: (id: string, notice: Parameters<ReturnType<typeof usePasteHintStore.getState>['notify']>[1]) => usePasteHintStore.getState().notify(id, notice),
      copy: (text: string) => { void navigator.clipboard?.writeText(text).catch(() => { /* the clipboard refused */ }) },
    }
    sayLastHang(snap, deps)
  }, [snap, activeId])

  // 2.1.3-beta.44: a terminal whose width main could not put right says so in its tab until it is in step.
  const toldWidths = useRef(new Set<string>())
  useEffect(() => { sayWidthsOutOfStep(snap?.outOfStep, toldWidths.current) }, [snap])

  // The helper cards, read as the overlay reads them and kept as the latest. The helper's row is held as long as it
  // reads the same, so a push that changes nothing of it recomputes no card.
  const row = snap?.services.find((s) => s.id === SERVICE_ID.helper)
  const held = useRef(row)
  if (!sameRow(held.current, row)) held.current = row
  useHelperCards(servicesOpen, held.current)

  // 2.1.3-beta.40: Slow, one word with two reasons (lib/services-slow.ts), never a toast.
  //  - Slow now (STAT40; every build): a freeze of 20 s, or three of 5 s within 10 min. It holds for 10 min after the
  //    last of them, and the one timeout below judges it again at that time.
  //  - A cause that keeps coming back (FRZ40 PR 4; the snapshot's `raise`, betas only; only the running build's
  //    freezes raise, #827), said until the week line has been on show, once per cause.
  // Slow now wins. A state of its own that is worse (Down, Degraded, Fallback) decides first. A raised cause is seen
  // when Services is open in Advanced with the week line on show (the panel tells the store which causes it stands for:
  // weekDrawn); opening Services in Simple, where the line is not drawn, sees nothing and the part goes on saying Slow. What is seen is
  // kept in the settings (servicesWeekSeen), so a restart does not say it again; a cause that has left the raise is
  // dropped from the list, so a return is said again, and after an update the list clears itself of what the new
  // build no longer raises. Nothing is said before the settings are loaded.
  const settingsLoaded = useSettingsStore((s) => s.isLoaded)
  const savedSeen = useSettingsStore((s) => s.settings.servicesWeekSeen)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const seen = useMemo(() => seenOf(savedSeen), [savedSeen])
  const drawn = useTitleStatusStore((s) => s.weekDrawn)
  useEffect(() => {
    if (!settingsLoaded) return
    const next = nextSeen(seen, snap, drawn)
    if (next) void updateSettings({ servicesWeekSeen: next })
  }, [settingsLoaded, seen, snap, drawn, updateSettings])
  const reason = slowReason(snap, settingsLoaded ? new Set(seen) : null, clock)

  // T2: a service that is down, degraded or on fallback is said only after 10 s of it, with one timeout armed on
  // entering it and cleared on leaving it. A service that comes back by itself is not news. Starting and Restarting
  // never wait.
  const services = snap?.services ?? []
  const wrong = services.some(isWrongRow)
  useEffect(() => {
    if (!wrong) { useTitleStatusStore.setState({ wrongLong: false }); return }
    const t = setTimeout(() => useTitleStatusStore.setState({ wrongLong: true }), WRONG_HOLD_MS)
    return () => clearTimeout(t)
  }, [wrong])

  // Slow now is a state and is said while Services is open too; a raised cause is news that showing the week line marks as
  // seen, so it is not said while the line is on show. Open in Simple it is not on show, and the part says it.
  const says = reason !== null && (reason.why === 'now' || !raiseOnShow(unseenRaise(snap, new Set(seen)), drawn))
  const reading = worstService(wrong && !wrongLong ? holdWrong(services) : services, says)
  const slow = says && reading.word === SLOW_WORD
  useEffect(() => {
    const was = useTitleStatusStore.getState().services
    if (was.reading.tone === reading.tone && was.reading.word === reading.word && was.reading.tip === reading.tip && was.slow === slow) return
    useTitleStatusStore.setState({ services: { reading, slow } })
  })

  // T1: the machines whose link is news, as the fold reads them. Written only when they change.
  const parts = useMachineParts()
  const machines: MachineNews[] = parts.map((p) => ({ key: p.key, name: p.name, word: p.word, state: p.state }))
  useEffect(() => {
    const was = useTitleStatusStore.getState().machines
    if (JSON.stringify(was) === JSON.stringify(machines)) return
    useTitleStatusStore.setState({ machines })
  })

  // T5: the Sentinel part, as the fold reads it (its dot's state and hover, and what is news: a breaking finding or a check
  // that could not run which Sentinel has not been opened on, lib/sentinel-news.ts). Nothing is news before the app's meta,
  // which holds what was seen, is loaded. Written only when it changes.
  const sentinelSnap = useSentinelStore((s) => s.snap)
  const sentinelOn = useSettingsStore((s) => isSentinelEnabled(s.settings.sentinelEnabled))
  const inUse = useSentinelInUse()
  // What opening Sentinel marks seen is what its overlay shows: the assistants in use, as the store is told here.
  useEffect(() => {
    useSentinelStore.setState({ inUse })
    return () => useSentinelStore.setState({ inUse: null })
  }, [inUse])
  const metaLoaded = useAppMetaStore((s) => s.isLoaded)
  const savedKeys = useAppMetaStore((s) => s.meta.sentinelSeen)
  const seenKeys = useMemo(() => new Set(sentinelSeenOf(savedKeys)), [savedKeys])
  useEffect(() => {
    const now: SentinelNow = sentinelOn && sentinelSnap
      ? { ...sentinelDot(sentinelSnap, inUse), news: metaLoaded ? sentinelNewsKeys(sentinelSnap, inUse, seenKeys) : [], failed: sentinelCheckFailed(sentinelSnap, inUse) }
      : { state: 'off', tip: 'Sentinel', news: [], failed: false }
    const was = useTitleStatusStore.getState().sentinel
    if (was.state === now.state && was.tip === now.tip && was.failed === now.failed && was.news.length === now.news.length && was.news.every((k, i) => k === now.news[i])) return
    useTitleStatusStore.setState({ sentinel: now })
  })

  // T3, the one timeout of slow now: at its end, and only while it is slow (open or shut: it is judged again then, so
  // the word is right when Services is shut).
  const until = reason?.why === 'now' ? reason.until : null
  useEffect(() => {
    if (until === null) return
    const t = setTimeout(() => useTitleStatusStore.setState({ clock: Math.max(Date.now(), until) }), Math.max(1, until - Date.now()))
    return () => clearTimeout(t)
  }, [until])
}

/** The feed as a part of the tree that draws nothing: its own state changes render only itself, never the bar. */
export function TitleStatusFeed({ servicesOpen }: { servicesOpen: boolean }): null {
  useTitleStatusFeed(servicesOpen)
  return null
}
