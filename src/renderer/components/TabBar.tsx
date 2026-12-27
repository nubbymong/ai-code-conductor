import React from 'react'
import { requestCloseSession } from '../stores/sshCloseStore'
import { useSessionStore } from '../stores/sessionStore'
import { useSessionsBesidesFigures } from '../lib/sessionsOn'
import { usePasteHintStore, type TabNotice } from '../stores/pasteHintStore'
import { tabRunStamp } from './TabToast'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import { ItemMenu, type MenuAt, type MenuEntry } from './ui/ItemMenu'
import { asks, MENU_WORDS } from './ui/menuWords'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { useResolvedTheme } from '../hooks/useThemeController'
import { useRegionTypography } from '../hooks/useTypography'
import { ViewType } from '../types/views'
import { PAGE_TAB_META } from '../page-tab-meta'
import type { PageView } from '../page-tabs'
import { BrandMark } from './BrandMark'
import { useCanvasQueue } from '../lib/canvasQueue'
import { useCanvasTotalsStore } from '../stores/canvasTotalsStore'
import { CanvasDecisionTabMark } from './CanvasDecisionNotices'
import { injectAttentionStyles } from '../utils/injectAttentionStyles'
import { claudeTabArgMarks, extraArgsMark, extraArgsTitleLines, type ExtraArgsMarks } from '../../shared/extra-args-marks'
import { isClaudeCodeTab } from '../hooks/useSwitchAccount'
import { isAsleep, useSleepStore } from '../stores/sleepStore'
import { useActiveStore } from '../stores/activeStore'
import { CARD_STATE_SAY, CardGlyph, rgbChannels, type CardGlyphName, type CardState } from './sidebar/Badges'
import { attentionShown, cardStateOf } from './sidebar/cardState'
import { useNotSetUpRule } from './sidebar/useMachineNotSetUp'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { useConfigStore } from '../stores/configStore'
import { sidebarSessionOrder } from '../lib/sessionOrder'

/** The session's display name: user-assigned work name, else the config label. */
function displayNameOf(s: { customName?: string; label: string }): string {
  return s.customName?.trim() || s.label
}

/**
 * S31, S34; lane L16.3: a Claude Code session's
 * extra CLI arguments, marked where its tab's other marks go (the sidebar row
 * draws the same mark). A session that loads a channel wears a small
 * monochrome inbound arrow (messages can arrive that nobody typed); one whose
 * saved arguments the rule refuses, so a start left them out, wears a slashed
 * circle that says why. Calm: the text colour, never a tint.
 */
function ExtraArgsTabMark({ marks }: { marks: ExtraArgsMarks | null }) {
  const mark = extraArgsMark(marks)
  if (!mark) return null
  return (
    <span className="shrink-0 relative z-10 inline-flex text-[var(--text-muted)]" title={mark.label} aria-label={mark.label} role="img" data-testid={`tab-extra-args-mark-${mark.kind}`}>
      {mark.kind === 'left-out' ? (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          <path d="M3.8 12.2 12.2 3.8" />
        </svg>
      ) : (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 1.5v8M4.8 6.5 8 9.7l3.2-3.2" />
          <path d="M2 10.5v3.5h12v-3.5" />
        </svg>
      )}
    </span>
  )
}

/**
 * The waiting-on-you mark (#364/#366, owner pick B): a small warning-colour
 * dot on the session tab while that session's canvas review queue is
 * non-empty — the same number the Canvas button wears, so the tab can be
 * found from across the app. Its own component because the queue is a hook
 * and tabs render in a loop; it hydrates the cross-canvas sweep lazily so a
 * background session's owed rounds count without its pane ever having opened.
 */
function TabCanvasQueueMark({ sessionId }: { sessionId: string }) {
  const queue = useCanvasQueue(sessionId)
  const totalsLoaded = useCanvasTotalsStore((s) => !!s.bySessionId[sessionId]?.loaded)
  const scheduleRefresh = useCanvasTotalsStore((s) => s.scheduleRefresh)
  // Debounced, not immediate: every tab hydrates its own session's sweep and
  // each sweep is synchronous file reads in main, so a window full of tabs
  // must coalesce with the push-driven refreshes instead of stampeding at
  // mount. Boot-time cost is bounded (canvases per session are capped).
  React.useEffect(() => {
    if (!totalsLoaded) scheduleRefresh(sessionId)
  }, [sessionId, totalsLoaded, scheduleRefresh])
  if (queue === 0) return null
  return (
    <span
      className="shrink-0 w-[7px] h-[7px] rounded-full relative z-10"
      style={{ background: 'var(--status-warning)' }}
      title={`${queue} canvas${queue === 1 ? '' : 'es'} waiting on you`}
      aria-label={`${queue} canvas${queue === 1 ? '' : 'es'} waiting on you`}
      data-testid="tab-canvas-queue-mark"
    />
  )
}

/**
 * Lane L19 recheck MINOR 2 (the approved "Notices and dialogs"
 * mockup v1, canvas 08b4724ed85379c60447085e, its marks()): a tab whose toast
 * holds a notice that needs the user (tone needs, waiting for an answer: a
 * prompt not sent, a send to many not delivered) wears the needs-you mark, so
 * one that comes while another tab is on show is not left unseen. A notice of
 * a run the tab has since restarted is over (TabToast tabRunStamp), so it
 * marks nothing. A canvas decision keeps its own mark (CanvasDecisionTabMark).
 */
function needsYouOn(held: TabNotice | undefined, stamp: string): boolean {
  return !!held && held.tone === 'needs' && (held.run === undefined || held.run === stamp)
}

/** The id of a tab's needs-you mark. The tab's button is described by it: a
 *  button's own children are not read out, so a screen reader hears "Needs
 *  you" with the tab's name only this way. */
export function needsYouMarkId(sessionId: string): string {
  return `tab-needs-you-${sessionId}`
}

/**
 * The needs-you mark as the approved mockup draws it (its index.html: the
 * tab's base rules :384-399, its v7 tab layer :777-801):
 *  - the amber mark with its soft halo (:395, :801), in the close button's
 *    place, which it gives to the close button under the pointer and while
 *    the close button has the keyboard's focus ring (:398; styles.css
 *    .tab-needs-you-mark);
 *  - the tab itself lit while the mark is on, its own colour from its left
 *    edge (:389, :783-785), but not the open tab (:800; styles.css
 *    .tab-needs-you-glow);
 *  - both beat as the toast's needs-you icon does (three beats, an asking
 *    signal: styles.css .tab-toast-beat).
 * Its words, "Needs you", are its label and title (needsYouMarkId).
 */
function TabNeedsYouMark({ sessionId, on, open, color }: { sessionId: string; on: boolean; open: boolean; color: string }) {
  if (!on) return null
  return (
    <>
      {!open && (
        <span
          aria-hidden
          className="tab-needs-you-glow tab-toast-beat"
          style={{ ['--tab-id' as string]: color }}
          data-testid="tab-needs-you-glow"
        />
      )}
      <span
        id={needsYouMarkId(sessionId)}
        role="img"
        aria-label={TOAST_WORDS.needsYou}
        title={TOAST_WORDS.needsYou}
        className="tab-needs-you-mark tab-toast-beat absolute right-[10px] top-1/2 -mt-[3.5px] w-[7px] h-[7px] rounded-full pointer-events-none z-10"
        style={{
          background: 'var(--status-warning)',
          boxShadow: '0 0 0 3px color-mix(in srgb, var(--status-warning) 20%, transparent), 0 0 9px 1px color-mix(in srgb, var(--status-warning) 50%, transparent)',
        }}
        data-testid="tab-needs-you-mark"
      />
    </>
  )
}

/**
 * The glyph at the head of a session tab. Every session gets its identity dot;
 * the Ask Conductor session gets the app monogram instead, because it is the
 * app answering rather than one of your projects. Rendered from ONE helper so
 * the normal and inline-rename branches cannot drift apart.
 *
 * The dot is its lamp, in the tab's own colour (--sc, styles.css .tab-dot).
 * 2.1.3-beta.33 (lane V1; the approved "Notices and dialogs" mockup v1, its
 * re-attaching): while the tab's session is not there yet (re-attaching,
 * restarting, or its link off: stores/tabLinkStore.ts, the tab's data-link)
 * the lamp is a ring, and it fills again on attach, by one eased number
 * (styles.css --ring); no pulse.
 */
function TabGlyph({ kind }: { kind?: 'ask' }) {
  if (kind === 'ask') {
    return <BrandMark className="tab-ask" />
  }
  return (
    <span
      className="tab-dot"
      aria-hidden
      data-testid="tab-lamp"
    />
  )
}

/** Mockup v7: a tab whose session carries an alert (an
 *  error, a lost connection, the Watchdog retrying or giving up) wears its
 *  mark at its right end, red or lime, the card's own mark for it. It steps
 *  left for the close button (styles.css .tab-al). */
const TAB_ALERT_GLYPH: Readonly<Partial<Record<CardState, CardGlyphName>>> = { error: 'alert', disconnected: 'off', retry: 'hg', gaveup: 'gaveup' }
function TabAlertMark({ state }: { state: CardState }) {
  const glyph = TAB_ALERT_GLYPH[state]
  if (!glyph) return null
  const say = CARD_STATE_SAY[state].charAt(0).toUpperCase() + CARD_STATE_SAY[state].slice(1)
  return (
    <span className="tab-al" role="img" aria-label={say} title={say} data-testid="tab-alert-mark" data-state={state}>
      <CardGlyph name={glyph} />
    </span>
  )
}

/**
 * Mockup v7's .over, its overflow() and overRowHtml(): the tabs
 * that do not fit. The strip scrolls (the wheel, the keys, or the list below)
 * and fades at the end that has more behind it; one button at its end counts
 * the tabs out of sight and lists them. Its count carries the worst of what
 * is out of sight, as that state's own mark and colour: an error, gave up or
 * a lost connection, then needs you, then a Watchdog retry. So nothing that
 * wants the user is ever out of sight.
 */
const OVER_RANK: readonly CardState[] = ['error', 'gaveup', 'disconnected', 'waiting', 'retry']
const OVER_GLYPH: Readonly<Partial<Record<CardState, CardGlyphName>>> = { waiting: 'need', error: 'alert', gaveup: 'gaveup', disconnected: 'off', retry: 'hg' }
/** The worst state among the tabs out of sight, as the count shows it. */
export function overWorst(states: readonly (CardState | undefined)[]): CardState | undefined {
  return OVER_RANK.find((s) => states.includes(s))
}

/** What the list of tabs out of sight says of one tab. */
export interface TabInfo { key: string; name: string; state?: CardState; color?: string; ask?: boolean }

/** A tab a tab's edge may stand past the strip's and still count as seen
 *  (mockup v7 overflow(): 10px). */
const OVER_SLACK = 10
/** How far in from the strip's edge a tab is brought into view: clear of the
 *  28px edge fade (mockup v7 reveal(): 34px), so the open tab's close button
 *  and alert mark are never drawn under the mask. */
const REVEAL_PAD = 34

/** The tabs of `row` out of sight, by key, and which ends have more behind
 *  them. Pure of React, so a test can lay the strip out. */
export function measureTabRow(row: HTMLElement): { hidden: string[]; left: boolean; right: boolean } {
  const max = row.scrollWidth - row.clientWidth
  if (!(max > 1)) return { hidden: [], left: false, right: false }
  const b = row.getBoundingClientRect()
  const hidden: string[] = []
  for (const t of Array.from(row.children) as HTMLElement[]) {
    const key = t.dataset.tabKey
    if (!key) continue
    const r = t.getBoundingClientRect()
    if (r.right > b.right + OVER_SLACK || r.left < b.left - OVER_SLACK) hidden.push(key)
  }
  return { hidden, left: row.scrollLeft > 1, right: row.scrollLeft < max - 1 }
}

/** Brings the tab `el` into the strip's view, a little in from its edge. */
function revealTab(row: HTMLElement, el: HTMLElement): void {
  const left = el.offsetLeft
  const right = left + el.offsetWidth
  let to: number | undefined
  if (left < row.scrollLeft + REVEAL_PAD) to = left - REVEAL_PAD
  else if (right > row.scrollLeft + row.clientWidth - REVEAL_PAD) to = right - row.clientWidth + REVEAL_PAD
  if (to === undefined) return
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const left2 = Math.max(0, to)
  if (typeof row.scrollTo === 'function') row.scrollTo({ left: left2, behavior: still ? 'auto' : 'smooth' })
  else row.scrollLeft = left2
}

/** The mark a row of the list wears for its tab's state: the needs-you dot,
 *  or its alert's mark, as the tab wears it. */
function OverRowMark({ state }: { state?: CardState }) {
  if (state === 'waiting') return <span className="tab-over-need" role="img" aria-label={TOAST_WORDS.needsYou} title={TOAST_WORDS.needsYou} data-testid="tab-over-need" />
  const glyph = state ? TAB_ALERT_GLYPH[state] : undefined
  if (!state || !glyph) return null
  const say = CARD_STATE_SAY[state].charAt(0).toUpperCase() + CARD_STATE_SAY[state].slice(1)
  return <span className="tab-over-al" data-state={state} role="img" aria-label={say} title={say} data-testid="tab-over-alert"><CardGlyph name={glyph} /></span>
}

/** The More tabs menu (11): a row per tab out of sight, in the strip's
 *  order, drawn as its tab (its dot, its name, its mark). Only session tabs
 *  scroll, so only they are ever listed: the page tabs have a block of their
 *  own. */
export function overTabsMenu(shown: readonly TabInfo[], open: (tab: TabInfo) => void): MenuEntry[] {
  return shown.map((i) => ({
    id: i.key,
    label: i.name,
    run: () => open(i),
    testId: 'tab-over-item',
    ...(i.state ? { attrs: { state: i.state } } : {}),
    content: (
      <span className="tab-over-row" style={i.color && !i.ask ? ({ ['--sc' as string]: rgbChannels(i.color) } as React.CSSProperties) : undefined}>
        <span className="tab-dot" aria-hidden />
        <span className="svc-mi-l tab-over-nm">{i.name}</span>
        <OverRowMark state={i.state} />
      </span>
    ),
  }))
}

/** A session tab's own menu (10), on its right-click: Rename… (the tab's
 *  name, in place) and Close session. */
export function tabMenu({ onRename, onClose }: { onRename: () => void; onClose: () => void }): MenuEntry[] {
  return [
    { id: 'rename', label: asks(MENU_WORDS.rename), run: onRename, testId: 'tab-menu-rename' },
    { id: 'close', label: MENU_WORDS.closeSession, red: true, run: onClose, testId: 'tab-menu-close' },
  ]
}

/** A page tab's own menu (43), on its right-click: Pin tab, then Close; a
 *  pinned tab has Close alone (a pinned page leaves by Close). It chooses
 *  nothing by being opened. */
export function pageTabMenu({ pinned, onPin, onClose }: { pinned: boolean; onPin: () => void; onClose: () => void }): MenuEntry[] {
  return [
    ...(pinned ? [] : [{ id: 'pin', label: MENU_WORDS.pinTab, run: onPin, testId: 'page-tab-menu-pin' }]),
    { id: 'close', label: MENU_WORDS.close, run: onClose, testId: 'page-tab-menu-close' },
  ]
}

/**
 * Inline rename editor rendered in place of the tab label while the session is
 * being renamed. Seeds with the current display name, selects-all on mount,
 * commits on Enter/blur, cancels on Esc. Blank commit clears the override
 * (renameSession reverts to the config label).
 */
function TabLabelEditor({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string
  onCommit: (name: string) => void
  onCancel: () => void
}) {
  const ref = React.useRef<HTMLInputElement>(null)
  // Guard so a blur triggered BY Enter/Esc doesn't double-fire a commit.
  const doneRef = React.useRef(false)

  React.useEffect(() => {
    const el = ref.current
    if (el) {
      el.focus()
      el.select()
    }
  }, [])

  return (
    <input
      ref={ref}
      type="text"
      defaultValue={initial}
      maxLength={80}
      // Clicks inside the field must not bubble to the tab button (which would
      // switch/deselect) — keep focus in the editor.
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          doneRef.current = true
          onCommit((e.currentTarget as HTMLInputElement).value)
        } else if (e.key === 'Escape') {
          doneRef.current = true
          onCancel()
        }
      }}
      onBlur={(e) => {
        if (doneRef.current) return
        doneRef.current = true
        onCommit((e.currentTarget as HTMLInputElement).value)
      }}
      className="tab-edit"
      aria-label="Session name"
      data-testid="tab-rename"
    />
  )
}

interface TabBarProps {
  /** The current main-pane view. When it is a page (not 'sessions'), no session
   *  tab is the active one — the active tab is a page tab. */
  activeView: ViewType
  /** Pages currently open as tabs, in strip order (tabs() of page-tabs.ts), rendered after the sessions. */
  openPageTabs: readonly PageView[]
  /** Activate a session tab (switches the pane back to sessions). */
  onActivateSession: (id: string) => void
  /** The open pages that are pinned: tabs of their own, left of the page tab. */
  pinnedPages: readonly PageView[]
  /** Activate an already-open page tab. */
  onActivatePage: (v: PageView) => void
  /** Close a page tab. */
  onClosePage: (v: PageView) => void
  /** Keep the page tab's page as a tab of its own. */
  onPinPage: (v: PageView) => void
}

export default function TabBar({ activeView, openPageTabs, pinnedPages, onActivateSession, onActivatePage, onClosePage, onPinPage }: TabBarProps) {
  // The strip shows no figure of the moment, so a status tick does not draw it (lib/sessionsOn.ts).
  const sessions = useSessionsBesidesFigures()
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  // The tabs in the sidebar's order (lane V3, lib/sessionOrder.ts): its top to
  // bottom is this strip's left to right, live as sessions move or regroup.
  const configs = useConfigStore((s) => s.configs)
  const notSetUpRule = useNotSetUpRule()
  const groups = useConfigStore((s) => s.groups)
  const orderedSessions = React.useMemo(
    () => sidebarSessionOrder(sessions, { configs, groups }),
    [sessions, configs, groups],
  )
  const renamingSessionId = useSessionStore((s) => s.renamingSessionId)
  const beginRename = useSessionStore((s) => s.beginRename)
  const renameSession = useSessionStore((s) => s.renameSession)
  // Each tab's notice that waits for an answer (its needs-you mark).
  const heldNotices = usePasteHintStore((s) => s.held)
  // Asleep, for a tab's name (a sleeping tab steps back as its card does).
  const silentSince = useSleepStore((s) => s.silentSince)
  const dismissedAt = useSleepStore((s) => s.attentionDismissedAt)
  const running = useActiveStore((s) => s.running)
  useSleepStore((s) => s.graceTick)
  const theme = useResolvedTheme()
  const headerType = useRegionTypography('header')
  // Each tab's link while its session is not live (lane V1: its lamp's ring).
  const links = useTabLinkStore((s) => s.links)

  // A tab's own menu, on the one menu part, at the pointer (one at a time): a
  // session tab's (10: id its session), or a page tab's (43: page its page).
  const [menu, setMenu] = React.useState<{ id: string; at: MenuAt; page?: PageView } | null>(null)
  // Mockup v7 .over: the tabs out of sight, the ends of the
  // strip with more behind them, and the list of them, open or not.
  const rowRef = React.useRef<HTMLDivElement>(null)
  const overRef = React.useRef<HTMLButtonElement>(null)
  const [hiddenKeys, setHiddenKeys] = React.useState<readonly string[]>([])
  const [fade, setFade] = React.useState<{ left: boolean; right: boolean }>({ left: false, right: false })
  // The More tabs menu, on the one menu part (which steps the native panes
  // aside for itself), from its button.
  const [overAt, setOverAt] = React.useState<HTMLElement | null>(null)

  // Inject styles on first render
  React.useEffect(() => {
    injectAttentionStyles()
  }, [])

  const measure = React.useCallback(() => {
    const row = rowRef.current
    if (!row) return
    const m = measureTabRow(row)
    setHiddenKeys((prev) => (prev.length === m.hidden.length && prev.every((k, i) => k === m.hidden[i]) ? prev : m.hidden))
    setFade((prev) => (prev.left === m.left && prev.right === m.right ? prev : { left: m.left, right: m.right }))
  }, [])
  // The tabs in the strip, by id and in order.
  const tabIds = orderedSessions.map((s) => s.id).join('\n')
  // A tab came, went or moved: measured before the strip is painted. No size need have changed, and what an observer hears is
  // answered a frame later, so the strip would be painted once with the old list of tabs out of sight. Bound to the ids, not
  // to every draw: a change of size is the observers'.
  React.useLayoutEffect(() => { measure() }, [tabIds, measure])
  // And whenever the strip or one of its tabs changes size, or it scrolls, once a frame. The tabs too: a status tick does not
  // draw the strip, so a tab that grows on its own (its new words, a mark that draws itself) is heard here.
  React.useEffect(() => {
    const row = rowRef.current
    if (!row) return
    let frame = 0
    const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure() }) }
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon)
    ro?.observe(row)
    for (const tab of Array.from(row.children)) ro?.observe(tab)
    row.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => { ro?.disconnect(); row.removeEventListener('scroll', soon); window.removeEventListener('resize', soon); if (frame) cancelAnimationFrame(frame) }
  }, [measure, tabIds])

  // The open session tab is always in view: brought in when it changes, or when
  // the list of tabs out of sight opens one. A page tab never scrolls out of
  // sight: its block is outside the row.
  const openKey = activeView === 'sessions' ? (activeSessionId ?? null) : null
  React.useEffect(() => {
    const row = rowRef.current
    if (!row || !openKey) return
    const el = (Array.from(row.children) as HTMLElement[]).find((t) => t.dataset.tabKey === openKey)
    if (el) { revealTab(row, el); measure() }
  }, [openKey, sessions.length, measure])

  // Nothing left out of sight: the list has nothing to say.
  React.useEffect(() => { if (hiddenKeys.length === 0) setOverAt(null) }, [hiddenKeys.length])

  if (sessions.length === 0 && openPageTabs.length === 0) return null

  const closeSession = (id: string) => {
    // item 4: a persistent SSH session gets the End-vs-Leave-running choice.
    requestCloseSession(id)
  }

  // What the list of tabs out of sight says of each tab (filled as each tab
  // is drawn below).
  const infos: TabInfo[] = []
  const overOpen = overAt !== null
  const toggleOver = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = e.currentTarget
    setOverAt((x) => (x ? null : el))
  }

  const strip = (
      <div
        ref={rowRef}
        className="tab-row"
        data-fade-left={fade.left ? '' : undefined}
        data-fade-right={fade.right ? '' : undefined}
        // A plain wheel turns the strip: it has nothing to scroll up or down.
        onWheel={(e) => {
          const row = rowRef.current
          if (!row || row.scrollWidth - row.clientWidth <= 1 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
          row.scrollLeft += e.deltaY
        }}
        data-testid="tab-row"
      >
      {orderedSessions.map((session) => {
        const needsAttention = attentionShown(session, activeSessionId === session.id && activeView === 'sessions')
        const isActive = activeSessionId === session.id && activeView === 'sessions'
        const color = resolveIdentityColor(session.identityColorKey ?? bucketLegacyColorToKey(session.color), theme)
        const name = displayNameOf(session)
        const isRenaming = renamingSessionId === session.id
        // Tooltip reveals the origin (config label + cwd) that the tab no longer
        // shows once a custom name is set.
        const originLine = session.customName?.trim() ? `${session.label} · ${session.workingDirectory}` : session.workingDirectory
        // S31, S34, S36: what its extra CLI
        // arguments load, or why a start left them out.
        const argMarks = isClaudeCodeTab(session) ? claudeTabArgMarks(session, window.electronPlatform) : null
        const tabTitle = [name, originLine, ...extraArgsTitleLines(argMarks)].join('\n')
        const needsYou = needsYouOn(heldNotices[session.id], tabRunStamp(session))
        // Mockup v7: the tab says what its card says, by the
        // same rule, worst first: an alert, ended, needs you, asleep. An alert
        // or an ended process outranks needs you here as on the card, so the
        // needs-you mark is drawn only while it is the tab's state.
        const asks = needsAttention || needsYou
        const asleep = !session.shellOnly && isAsleep({ silentSince: silentSince[session.id], dismissedAt: dismissedAt[session.id], needsAttention: asks || session.needsAttention === true, running: !!running[session.id], now: Date.now() })
        const state: CardState = cardStateOf(session, { needsAttention: asks, working: false, asleep, notSetUp: notSetUpRule(session) })
        const askOn = state === 'waiting'
        // The Ask Conductor session is the app answering, not a project: its
        // tab takes the accent, as a page tab does (mockup v7 [data-ask]).
        const ask = session.kind === 'ask'
        infos.push({ key: session.id, name, state, color, ask })

        return (
          // The shell carries the tab's look (styles.css .tab). The close
          // button is a SIBLING of the tab button -- not a descendant -- so
          // there are no nested interactive elements (invalid HTML).
          // `session-tab-shell`: the needs-you mark gives the close button its
          // place under the pointer and on its focus ring (styles.css).
          <div
            key={session.id}
            className="session-tab-shell tab"
            data-tab-key={session.id}
            data-open={isActive ? 'true' : undefined}
            data-state={state}
            data-ask={ask ? '' : undefined}
            data-link={links[session.id]}
            style={ask ? undefined : ({ ['--sc' as string]: rgbChannels(color) } as React.CSSProperties)}
          >
            {isRenaming ? (
              // While renaming, the tab is a plain container (NOT a <button>) so
              // the <input> isn't nested in interactive content (invalid HTML +
              // flaky focus in Chromium).
              <div className="tab-main">
                <TabGlyph kind={session.kind} />
                <TabLabelEditor
                  initial={name}
                  onCommit={(v) => renameSession(session.id, v)}
                  onCancel={() => beginRename(null)}
                />
              </div>
            ) : (
              <button
                data-testid="session-tab"
                onClick={() => onActivateSession(session.id)}
                onDoubleClick={() => beginRename(session.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  onActivateSession(session.id)
                  setMenu({ id: session.id, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } })
                }}
                aria-label={name}
                aria-current={isActive ? 'true' : undefined}
                aria-describedby={askOn ? needsYouMarkId(session.id) : undefined}
                title={tabTitle}
                data-attention={needsAttention ? 'true' : undefined}
                className="tab-main focus-ring"
              >
                {/* Its dot is its light: dim while the tab is off, bright
                    while it is open. The Ask session wears the app monogram. */}
                <TabGlyph kind={session.kind} />
                <span className="tab-tx">
                  <span className="tab-nm">{name}</span>
                  <span className="tab-mk">
                    <ExtraArgsTabMark marks={argMarks} />
                    <TabCanvasQueueMark sessionId={session.id} />
                    {/* 2.1.3-beta.31 (RC2): a canvas decision that
                        has not reached this session's agent. */}
                    <CanvasDecisionTabMark sessionId={session.id} />
                  </span>
                </span>
                <TabAlertMark state={state} />
                {/* Needs you: the session asks (needsAttention), or a notice
                    in its toast waits for an answer (lane L19). */}
                <TabNeedsYouMark sessionId={session.id} on={askOn} open={isActive} color={color} />
              </button>
            )}
            {/* Close button is a sibling of the tab button, at the tab's
                right end. stopPropagation prevents the underlying tab
                button's click from firing. */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                closeSession(session.id)
              }}
              aria-label={`Close ${name}`}
              title={`Close ${name}`}
              // Shown under the pointer and on its own focus ring (the
              // keyboard reaches it), where the needs-you mark gives it its
              // place (the approved mockup's .tab-x:focus-visible).
              className="session-tab-close tab-x"
              data-testid="session-tab-close"
            >
              <CardGlyph name="x" />
            </button>
          </div>
        )
      })}
      </div>
  )
  const shown = hiddenKeys.map((k) => infos.find((i) => i.key === k)).filter((i): i is TabInfo => i !== undefined)
  const worst = overWorst(shown.map((i) => i.state))
  const overSay = 'More tabs' + (worst ? `, ${CARD_STATE_SAY[worst]}` : '')
  const overGlyph = worst ? OVER_GLYPH[worst] : undefined

  return (
    <div className="tab-strip" style={headerType}>
      {strip}
      {/* Mockup v7 .over: the tabs out of sight, counted; the
          count carries the worst of them, and lists them. Gone while every
          tab is in view. */}
      <button
        ref={overRef}
        type="button"
        className="tab-over"
        data-off={shown.length === 0 && !overOpen ? '' : undefined}
        data-attention={worst === 'waiting' ? 'true' : undefined}
        data-alert={worst && worst !== 'waiting' ? worst : undefined}
        aria-haspopup="menu"
        aria-expanded={overOpen}
        aria-label={overSay}
        title={overSay}
        tabIndex={shown.length === 0 ? -1 : undefined}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={toggleOver}
        data-testid="tab-over"
      >
        <span className={worst === 'waiting' ? 'tab-over-n tab-toast-beat' : 'tab-over-n'} data-testid="tab-over-count">
          {overGlyph && <CardGlyph name={overGlyph} className="tab-over-i" />}
          {shown.length}
        </span>
        <svg className="tab-over-ch" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {overAt && (
        <ItemMenu
          label="More tabs"
          items={overTabsMenu(shown, (i) => onActivateSession(i.key))}
          at={overAt}
          onClose={() => setOverAt(null)}
          testId="tab-over-menu"
        />
      )}

      {/* The page tabs (One page tab): the pinned pages, then the one page tab
          that shows the rest, in a block of their own at the strip's right
          edge. Outside the scrolling row: never scrolled out of sight, never
          listed in More tabs, never measured. A page tab takes the app accent
          rather than a per-session identity colour, and carries the same
          close affordance. Its right-click opens its menu (43). */}
      {openPageTabs.length > 0 && (
        <div className="tab-pages" data-testid="tab-pages" role="group" aria-label="Pages">
          {openPageTabs.map((v) => {
            const meta = PAGE_TAB_META[v]
            if (!meta) return null
            const isActive = activeView === v
            const isPinned = pinnedPages.includes(v)
            // What a screen reader and the tooltip say: a pinned tab says so (it is upright, the page tab is italic).
            const say = isPinned ? `${meta.label}, pinned` : meta.label
            return (
              <div key={`page:${v}`} className="tab" data-page={v} data-pinned={isPinned ? '' : undefined} data-open={isActive ? 'true' : undefined}>
                <button
                  data-testid="page-tab"
                  data-page={v}
                  onClick={() => onActivatePage(v)}
                  // A right-click chooses nothing: the page stays where it was.
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ id: `page:${v}`, page: v, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } })
                  }}
                  aria-label={say}
                  aria-current={isActive ? 'page' : undefined}
                  title={say}
                  className="tab-main focus-ring"
                >
                  <span className="tab-ico">{meta.icon}</span>
                  <span className="tab-tx"><span className="tab-nm">{meta.label}</span></span>
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onClosePage(v) }}
                  aria-label={`Close ${meta.label}`}
                  title={`Close ${meta.label}`}
                  className="tab-x"
                  data-testid="page-tab-close"
                >
                  <CardGlyph name="x" />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {menu && (
        <ItemMenu
          label={menu.page ? 'Page tab' : 'Tab'}
          items={menu.page
            ? pageTabMenu({
                pinned: pinnedPages.includes(menu.page),
                onPin: () => onPinPage(menu.page!),
                onClose: () => onClosePage(menu.page!),
              })
            : tabMenu({ onRename: () => beginRename(menu.id), onClose: () => closeSession(menu.id) })}
          at={menu.at}
          onClose={() => setMenu(null)}
          testId={menu.page ? 'page-tab-menu' : 'tab-menu'}
        />
      )}
    </div>
  )
}
