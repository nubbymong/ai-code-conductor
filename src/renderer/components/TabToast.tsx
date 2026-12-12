import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePasteHintStore, type TabNotice } from '../stores/pasteHintStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useMenuOccludesNativePanes, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import { useCanvasDecisionNoticeStore, useCanvasDecisionNotices } from '../stores/canvasDecisionNoticeStore'
import { injectAttentionStyles } from '../utils/injectAttentionStyles'
import { DECISION_WORDS, TOAST_MS, TOAST_WORDS, decisionSent, decisionToastWords, hintText, wordsOfNote, type ToastHintPart, type ToastWords } from '../lib/tab-toast-words'
import type { CanvasDecisionNotice } from '../../shared/canvas-decision-notice'
import { partnerPtyIdOf, PARTNER_PLACES } from '../../shared/multi-spawn-rule'

/**
 * planning #553 (2.1.3-beta.32, lane L19): a tab's toast. The owner, 8 Dec
 * 2026: "notifications are good but the way you show them should be a toast
 * coming out of the top left of the status bar and should look more blended
 * with the app". Drawn from the approved "Notices and dialogs" mockup v1
 * (canvas 08b4724ed85379c60447085e): a lip that rises out of the top-left
 * corner of the tab's status line, on the line's own surface (no bottom edge,
 * no left edge, one rounded corner), one row high, as wide as its words. It
 * lies over the foot of the terminal and takes no room: its anchor is a line
 * of no height above the status line, and the clip it rises through is cut at
 * the line's top edge, so it comes out of the line, not over it, and nothing
 * above or below it ever moves.
 *
 * One notice at a time in a tab (stores/pasteHintStore.ts). A newer one swaps
 * in: the words fade out, the lip eases to its new width and keeps its place,
 * and the new words fade in. A notice with a time goes back into the line
 * when it is up (it stays while the pointer is on it, and a click on one with
 * nothing to answer sends it away); one that needs an answer, and
 * Disconnected, stay until answered or resolved. Announced politely
 * (role="status"), never takes the focus; its action and its More menu are
 * buttons the keyboard reaches. Motion off: no rise, no pulse, every change
 * in place (styles.css).
 */

/** Each half of a swap: the words fade out, then in (the mockup's 110 ms). */
export const TOAST_HALF_MS = 110
/** The rise and the fall (the mockup's 220 ms). */
export const TOAST_MOTION_MS = 220
/** How long a pressed action shows pressed. */
const PRESS_MS = 320
/** A tab change puts the notice in place with no move: transitions are off
 *  for about two frames. */
const INSTANT_MS = 34

/** The tab's run: a Restart of the tab (createdAt), of its session's view
 *  alone (sessionGeneration) or of either partner alone (partnerGeneration;
 *  herePartnerGeneration, this computer's partner of a session on another
 *  machine, Command buttons v1) changes it. A notice raised with the run it
 *  was raised in (Disconnected) is resolved when it changes. The second
 *  partner's count is added only once it has one, so a stamp of a tab with
 *  none reads as it always did. */
export function tabRunStamp(s: Pick<Session, 'createdAt' | 'sessionGeneration' | 'partnerGeneration' | 'herePartnerGeneration'> | undefined): string {
  if (!s) return ''
  const base = `${s.createdAt}/${s.sessionGeneration ?? 0}/${s.partnerGeneration ?? 0}`
  return s.herePartnerGeneration ? `${base}/${s.herePartnerGeneration}` : base
}

function motionOff(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A notice as the lip draws it: one of the store's, or a canvas decision
 *  that did not reach the agent (useDecisionNotice), which carries its
 *  decision and its sentence for the title. */
type DrawnNotice = TabNotice & { decision?: CanvasDecisionNotice; title?: string }

function wordsOf(n: DrawnNotice): ToastWords {
  if (n.raw) return wordsOfNote(n.text)
  return { text: n.text, hint: n.hint, ...(n.title ? { title: n.title } : {}) }
}

/** Keys of decision notices: below zero, so never a store notice's. */
let decisionKey = 0

/** After a Send again or a Dismiss, the tab's decisions are read again (main
 *  pushes a change too; this does not wait for it). */
const rereadDecisions = (sessionId: string) => { void useCanvasDecisionNoticeStore.getState().refresh(sessionId) }

/** Send again: main hands the record's own line to the typing (canvas:
 *  decisionSendAgain). Taken: "Review 1 sent"; not: "Not sent again". */
function sendDecisionAgain(sessionId: string, d: CanvasDecisionNotice): void {
  const notSent = () => usePasteHintStore.getState().notify(sessionId, { text: DECISION_WORDS.notSentAgain, hint: [DECISION_WORDS.notSentAgainHint], tone: 'error', ms: TOAST_MS.paste, origin: 'decision' })
  const send = window.electronAPI?.canvas?.decisionSendAgain
  if (typeof send !== 'function') { notSent(); return }
  void Promise.resolve().then(() => send({ sessionId, key: d.key })).then((res) => {
    if (res?.sent) usePasteHintStore.getState().notify(sessionId, { text: decisionSent(d.line), tone: 'ok', ms: TOAST_MS.sent, origin: 'decision' })
    else notSent()
    rereadDecisions(sessionId)
  }, notSent)
}

/** Dismiss, once the line is copied: the decision leaves the app's record
 *  (canvas:decisionDismiss), so it is never typed later. One main cannot
 *  claim now (on its way) stays: "Not dismissed". */
function dismissDecision(sessionId: string, d: CanvasDecisionNotice): void {
  const kept = () => usePasteHintStore.getState().notify(sessionId, { text: DECISION_WORDS.notDismissed, hint: [DECISION_WORDS.notDismissedHint], tone: 'error', ms: TOAST_MS.paste, origin: 'decision' })
  const dismiss = window.electronAPI?.canvas?.decisionDismiss
  if (typeof dismiss !== 'function') { kept(); return }
  void Promise.resolve().then(() => dismiss({ sessionId, key: d.key })).then((res) => {
    if (res?.dismissed !== true) kept()
    rereadDecisions(sessionId)
  }, kept)
}

/**
 * Review MAJOR (fix round 1): the tab's canvas decision that did not reach
 * its agent, as its toast (the approved mockup's "Review 1 not delivered",
 * its reason, Send again, and More with Copy line and Dismiss after it),
 * from main's decision record (stores/canvasDecisionNoticeStore). One that
 * did not get through is drawn; one on its way is not (lib/tab-toast-words
 * decisionToastWords). A notice of the store's, newer, is drawn over it, and
 * it comes back when that one goes. The same notice object while its
 * decision reads the same, so a read again of the record does not swap it.
 */
function useDecisionNotice(sessionId: string, list: readonly CanvasDecisionNotice[]): DrawnNotice | null {
  const first = list.find((n) => decisionToastWords(n) !== null) ?? null
  const sig = first ? JSON.stringify([first.key, first.line, first.reason ?? '', first.ended, first.offered === true]) : ''
  const firstNow = useRef(first)
  firstNow.current = first
  return useMemo(() => {
    const d = firstNow.current
    const w = d ? decisionToastWords(d) : null
    if (!d || !w) return null
    return {
      key: --decisionKey,
      text: w.text,
      ...(w.hint ? { hint: w.hint } : {}),
      tone: 'needs',
      ms: null,
      origin: 'decision',
      copy: d.line,
      dismissAfterCopy: true,
      decision: d,
      title: w.title,
      ...(w.sendable ? { action: { label: TOAST_WORDS.sendAgain, run: () => sendDecisionAgain(sessionId, d) } } : {}),
    }
  }, [sessionId, sig])
}

function Icon({ notice }: { notice: TabNotice }) {
  // Needs you: the icon beats, three times (styles.css .tab-toast-beat).
  const common = { className: notice.tone === 'needs' ? 'tab-toast-ico tab-toast-beat' : 'tab-toast-ico', 'aria-hidden': true, 'data-testid': 'tab-toast-icon' } as const
  if (notice.icon === 'off') {
    return (
      <svg {...common} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" data-icon="off">
        <path d="M1.5 12h5M17.5 12h5M9 9l6 6M15 9l-6 6" />
      </svg>
    )
  }
  if (notice.icon === 'up') {
    return (
      <svg {...common} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" data-icon="up">
        <path d="M8 13V3.5M3.8 7.6L8 3.4l4.2 4.2" />
      </svg>
    )
  }
  if (notice.tone === 'ok') {
    return (
      <svg {...common} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" data-icon="ok">
        <path d="M3.2 8.6l3 3 6.4-7.2" />
      </svg>
    )
  }
  if (notice.tone === 'info') {
    return (
      <svg {...common} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" data-icon="info">
        <circle cx="8" cy="8" r="6.4" />
        <path d="M8 7.4v3.6M8 5h.01" />
      </svg>
    )
  }
  return (
    <svg {...common} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" data-icon={notice.tone}>
      <circle cx="8" cy="8" r="6.4" />
      <path d="M8 4.8v3.8M8 11h.01" />
    </svg>
  )
}

function Hint({ hint }: { hint: readonly ToastHintPart[] }) {
  return (
    <span className="tab-toast-h" data-testid="tab-toast-hint">
      {hint.map((p, i) => typeof p === 'string'
        ? <React.Fragment key={i}>{p}</React.Fragment>
        : 'code' in p
          ? <code key={i}>{p.code}</code>
          : <span key={i} className="tab-toast-kbd">{p.kbd}</span>)}
    </span>
  )
}

const DOTS = (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden><circle cx="3.2" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="12.8" cy="8" r="1.4" /></svg>
)

/** The More menu: Copy line, then Dismiss (offered only once the line is
 *  copied, for a notice whose giver asks that). Portalled onto the body, so
 *  no clip cuts it; it opens up from the three dots, end-aligned. */
function NoticeMenu({ notice, trigger, onClose, onDismiss }: {
  notice: TabNotice
  trigger: HTMLButtonElement
  onClose: (refocus: boolean) => void
  onDismiss: () => void
}) {
  useMenuOccludesNativePanes(true, { onBody: true })
  const menuRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const r = trigger.getBoundingClientRect()
  const style: React.CSSProperties = {
    position: 'fixed',
    right: Math.max(0, window.innerWidth - (r.right + 4)),
    bottom: Math.max(0, window.innerHeight - (r.top - 8)),
  }

  useLayoutEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || trigger.contains(t)) return
      onClose(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true) }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [trigger, onClose])

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Tab') { e.preventDefault(); onClose(true); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at - 1 + list.length) % list.length
    list[next]?.focus()
  }

  const copy = () => {
    const line = notice.copy ?? ''
    try {
      void navigator.clipboard.writeText(line).then(() => setCopied(true), () => setCopied(false))
    } catch {
      setCopied(false)
    }
  }
  const dismissOff = notice.dismissAfterCopy === true && !copied

  return createPortal(
    <div ref={menuRef} role="menu" aria-label={TOAST_WORDS.menuLabel} className="tab-toast-menu" style={style} onKeyDown={onMenuKey} data-testid="tab-toast-menu">
      {/* 2.1.3-beta.34 (Restart session v2): the notice's own items first. */}
      {(notice.menu ?? []).map((item, i) => (
        <button key={i} type="button" role="menuitem" tabIndex={-1} className="tab-toast-mi" onClick={() => { onClose(false); item.run() }} data-testid="tab-toast-menu-item">
          {item.label}
        </button>
      ))}
      <button type="button" role="menuitem" tabIndex={-1} className="tab-toast-mi" onClick={copy} data-testid="tab-toast-copy">
        {copied ? TOAST_WORDS.copied : TOAST_WORDS.copyLine}
      </button>
      <div className="tab-toast-mrule" role="separator" />
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="tab-toast-mi tab-toast-mi--danger"
        aria-disabled={dismissOff ? true : undefined}
        onClick={() => { if (!dismissOff) onDismiss() }}
        data-testid="tab-toast-dismiss"
      >
        {TOAST_WORDS.dismiss}
      </button>
    </div>,
    document.body,
  )
}

/** The lip's height (styles.css .tab-toast). */
export const TOAST_LIP_PX = 29

/** The notice the tab's toast draws now: the store's (unless raised in a run
 *  of the tab that has since restarted: a Disconnected the tab's Restart
 *  answered is over), else its canvas decision not delivered. */
function useTabNotice(sessionId: string, stamp: string): { shown: TabNotice | null; notice: DrawnNotice | null } {
  const shown = usePasteHintStore((s) => s.notices[sessionId] ?? null)
  const decision = useDecisionNotice(sessionId, useCanvasDecisionNotices(sessionId))
  return { shown, notice: (shown && shown.run !== undefined && shown.run !== stamp ? null : shown) ?? decision }
}

/**
 * Whether the tab's toast is drawn: a notice is up, or the last one is still
 * falling back into the line (TOAST_MOTION_MS; none with motion off, where
 * it goes in place). Lane L19 recheck NIT 3: a native pane that gave the lip
 * its band keeps it until the fall ends, so the pane does not paint over the
 * lip while it sinks. Set in the render the notice goes in (React's derived
 * state), so the pane never reads a moment with neither.
 */
export function useTabToastUp(sessionId: string): boolean {
  const stamp = useSessionStore((s) => tabRunStamp(s.sessions.find((x) => x.id === sessionId)))
  const up = useTabNotice(sessionId, stamp).notice !== null
  const [wasUp, setWasUp] = useState(up)
  const [falling, setFalling] = useState(false)
  if (up !== wasUp) {
    setWasUp(up)
    setFalling(!up && !motionOff())
  }
  useEffect(() => {
    if (!falling) return
    const t = setTimeout(() => setFalling(false), TOAST_MOTION_MS)
    return () => clearTimeout(t)
  }, [falling])
  return up || falling
}

/**
 * Lane L19 recheck NIT 4: the terminal pane the tab shows now, which takes
 * the keyboard back. The partner shell in view when one is on show (either
 * one, Command buttons v1; the same rule as the command bar's keyboardTo),
 * else its own terminal. Only the pane on show listens for
 * ccc:focus-terminal (TerminalView, isActive), and marks itself
 * data-terminal-active, so the partner is read from that mark: a request to
 * the hidden main pane would leave the focus on the page.
 */
export function shownTerminalOf(sessionId: string): string {
  const partners = PARTNER_PLACES.map((place) => partnerPtyIdOf(sessionId, place))
  for (const el of document.querySelectorAll<HTMLElement>('[data-terminal-active]')) {
    const shown = el.dataset.terminalSession
    if (shown !== undefined && partners.includes(shown)) return shown
  }
  return sessionId
}

/**
 * Review MAJOR (fix round 1): a native pane (the Browser's page, an
 * account's sign-in pane: WebContentsViews) paints above every HTML element,
 * the toast too. While the tab's toast is up, a pane whose foot lies on the
 * band the lip rises into gives that band back: its bounds end at the band's
 * top (WebviewPane measure). The band is the lip's height above the tab's
 * toast anchor, across the anchor's width (the lip's width changes with its
 * words; the band does not, so a swap moves nothing native). Null when the
 * tab has no anchor mounted (another tab on show).
 */
export function tabToastBand(sessionId: string): { left: number; right: number; top: number; bottom: number } | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-testid="tab-toast-anchor"]')) {
    if (el.dataset.session !== sessionId) continue
    const a = el.getBoundingClientRect()
    return { left: a.left, right: a.left + a.width, top: a.top - TOAST_LIP_PX, bottom: a.top }
  }
  return null
}

/** The toast of the tab `sessionId`. Mounted once, above the status line, for
 *  the tab on show (SessionStatusStrip): keyed by the tab, so a tab change
 *  puts that tab's notice in place without a rise. */
export function TabToast({ sessionId }: { sessionId: string }) {
  const stamp = useSessionStore((s) => tabRunStamp(s.sessions.find((x) => x.id === sessionId)))
  const { shown, notice } = useTabNotice(sessionId, stamp)
  // What the lip shows: the notice on show, or the last one while it falls.
  const [drawn, setDrawn] = useState<DrawnNotice | null>(notice)
  const [open, setOpen] = useState(notice !== null)
  const [swap, setSwap] = useState(false)
  // A tab change: the notice already up is put in place, not risen.
  const [instant, setInstant] = useState(notice !== null)
  const [rising, setRising] = useState(false)
  const [pressed, setPressed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const toastRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const widthFrom = useRef<number | null>(null)
  const hovered = useRef(false)
  // What the effects below read as it is now, not as it was at their render.
  const drawnNow = useRef(drawn)
  const openNow = useRef(open)
  const menuOpenNow = useRef(menuOpen)
  drawnNow.current = drawn
  openNow.current = open
  menuOpenNow.current = menuOpen
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => { timers.current.delete(t); fn() }, ms)
    timers.current.add(t)
  }, [])
  const stopAll = useCallback(() => {
    for (const t of timers.current) clearTimeout(t)
    timers.current.clear()
  }, [])

  useEffect(() => { injectAttentionStyles() }, [])
  useEffect(() => () => {
    stopAll()
    // A keyboard tab change (Ctrl+Tab, Ctrl+1-9) unmounts the toast with the
    // pointer still on it, or its menu still open, and no pointerleave comes:
    // the notice's time, stopped by hold(), goes on from here, so it never
    // stays in its tab for good.
    if (hovered.current || menuOpenNow.current) usePasteHintStore.getState().release(sessionId)
  }, [stopAll, sessionId])

  // A tab change: transitions come back two frames after the notice is in place.
  useEffect(() => {
    if (!instant) return
    const t = setTimeout(() => setInstant(false), INSTANT_MS)
    return () => clearTimeout(t)
  }, [instant])

  useEffect(() => {
    const st = usePasteHintStore.getState()
    for (const n of [st.held[sessionId], st.notices[sessionId], ...(st.queued[sessionId] ?? [])]) {
      if (n && n.run !== undefined && n.run !== stamp) st.dismiss(sessionId, n.key)
    }
  }, [stamp, sessionId, shown])

  // Lane L19 recheck MINOR 2: a start note's time starts once it is drawn
  // here, in the tab on show (pasteHintStore untilSeen). Second recheck
  // (MINOR 2): and only while the sessions column is on screen. App keeps it
  // mounted with display: none while a page (Machines, Accounts, Settings)
  // is shown (TabOnScreen), and a note drawn there is not seen.
  const onScreen = useSurfaceOnScreen()
  useEffect(() => {
    if (onScreen && drawn && shown && drawn.key === shown.key) usePasteHintStore.getState().seen(sessionId, drawn.key)
  }, [onScreen, drawn, shown, sessionId])

  // The notice on show changed.
  useEffect(() => {
    const drawn = drawnNow.current
    const open = openNow.current
    if (notice === drawn) return
    stopAll()
    setMenuOpen(false)
    const el = toastRef.current
    if (!notice) {
      // Back into the line; the words go once it is down.
      setOpen(false)
      setSwap(false)
      later(() => { setDrawn(null); if (toastRef.current) toastRef.current.style.width = '' }, motionOff() ? 0 : TOAST_MOTION_MS)
      return
    }
    if (!drawn || !open) {
      // It rises out of the line at the width of its words.
      if (el) el.style.width = ''
      widthFrom.current = null
      setSwap(false)
      setDrawn(notice)
      setRising(true)
      return
    }
    if (motionOff() || !el) {
      if (el) el.style.width = ''
      setDrawn(notice)
      return
    }
    // One is up: its words fade out, the lip keeps its place and eases to the
    // new width, and the new words fade in.
    const from = el.getBoundingClientRect().width
    el.style.width = `${from}px`
    setSwap(true)
    later(() => {
      widthFrom.current = from
      setDrawn(notice)
    }, TOAST_HALF_MS)
  }, [notice, later, stopAll])

  // The rise: drawn closed first, then opened, so the move is seen.
  useLayoutEffect(() => {
    if (!rising) return
    const el = toastRef.current
    if (el) void el.offsetWidth
    setRising(false)
    setOpen(true)
  }, [rising])

  // A swap's second half: the lip eases from its old width to the new words'.
  useLayoutEffect(() => {
    const el = toastRef.current
    const from = widthFrom.current
    if (!el || from === null) return
    widthFrom.current = null
    el.style.width = ''
    const to = el.getBoundingClientRect().width
    el.style.width = `${from}px`
    void el.offsetWidth
    el.style.width = `${to}px`
    setSwap(false)
  }, [drawn])

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false)
    if (refocus) moreRef.current?.focus()
    if (!hovered.current) usePasteHintStore.getState().release(sessionId)
  }, [sessionId])

  const words = drawn ? wordsOf(drawn) : null
  // A note given as a sentence keeps the sentence on its title (wordsOfNote).
  const title = words ? words.title ?? [words.text, hintText(words.hint)].filter(Boolean).join(' - ') : undefined

  const onAction = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!drawn?.action) return
    setPressed(true)
    later(() => setPressed(false), PRESS_MS)
    drawn.action.run()
  }
  const onMore = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (menuOpen) { closeMenu(false); return }
    usePasteHintStore.getState().hold(sessionId)
    setMenuOpen(true)
  }
  // A click on a notice with nothing to answer sends it away.
  const onToastClick = () => {
    if (drawn && drawn.ms !== null && notice?.key === drawn.key) usePasteHintStore.getState().clear(sessionId)
  }

  return (
    <div className="tab-toast-anchor" data-instant={instant ? '' : undefined} data-session={sessionId} data-testid="tab-toast-anchor">
      <div className="tab-toast-clip">
        <div
          ref={toastRef}
          className="tab-toast"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-tone={drawn?.tone ?? 'info'}
          data-open={open && drawn ? '' : undefined}
          data-swap={swap ? '' : undefined}
          data-testid="tab-toast"
          title={title}
          onPointerEnter={() => { hovered.current = true; usePasteHintStore.getState().hold(sessionId) }}
          onPointerLeave={() => { hovered.current = false; if (!menuOpen) usePasteHintStore.getState().release(sessionId) }}
          onClick={onToastClick}
        >
          {drawn?.tone === 'needs' && <span className="tab-toast-lit attention-pulse-bg" aria-hidden data-testid="tab-toast-light" />}
          <span className="tab-toast-in" data-testid="tab-toast-row">
            {drawn && words && (
              <>
                <Icon notice={drawn} />
                <span className="tab-toast-t" data-testid="tab-toast-text">{words.text}</span>
                {words.hint && words.hint.length > 0 && <Hint hint={words.hint} />}
                {drawn.where && <span className="tab-toast-where" data-testid="tab-toast-where">{drawn.where}</span>}
                {(drawn.action || drawn.copy !== undefined) && (
                  <span className="tab-toast-cap" data-testid="tab-toast-actions">
                    {drawn.action && (
                      <button type="button" className="tab-toast-act" data-press={pressed ? '' : undefined} onClick={onAction} data-testid="tab-toast-action">
                        {drawn.action.label}
                      </button>
                    )}
                    {drawn.copy !== undefined && (
                      <button
                        ref={moreRef}
                        type="button"
                        className="tab-toast-more"
                        aria-label={TOAST_WORDS.more}
                        title={TOAST_WORDS.more}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={onMore}
                        data-testid="tab-toast-more"
                      >
                        {DOTS}
                      </button>
                    )}
                  </span>
                )}
              </>
            )}
          </span>
        </div>
      </div>
      {menuOpen && drawn && moreRef.current && (
        <NoticeMenu
          notice={drawn}
          trigger={moreRef.current}
          onClose={closeMenu}
          onDismiss={() => {
            setMenuOpen(false)
            if (drawn.decision) dismissDecision(sessionId, drawn.decision)
            else usePasteHintStore.getState().dismiss(sessionId, drawn.key)
            // The menu that held the focus is gone with the notice: the
            // keyboard goes back to the pane the tab shows (its partner
            // shell when that is up), never to the page.
            window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: shownTerminalOf(sessionId) } }))
          }}
        />
      )}
    </div>
  )
}
