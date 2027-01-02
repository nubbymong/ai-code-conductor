import React, { useRef, useState } from 'react'
import { useSessionBesidesFigures } from '../../lib/sessionsOn'
import { useSettingsStore } from '../../stores/settingsStore'
import { useTipsStore, countUnseenTips } from '../../stores/tipsStore'
import { usePasteHintStore } from '../../stores/pasteHintStore'
import { TOAST_WORDS } from '../../lib/tab-toast-words'
import { TIP_PROVIDER_NAMES } from '../../tips-library'
import { launchAskConductor, useAskErrorStore, ASK_LABEL, askSessionIsLive, findAskSession, useAskNoticeStore, shownAsk, cancelAsk, askNoticeText, askNoticeShort, listenForAskNotices } from '../../lib/askConductor'
import { waitingName } from '../../lib/commandBroadcast'
import { ASK_CLAUDE_OFF, useAskConductorBlocked, useAskConductorChoiceShown, useAskConductorProvider } from '../../lib/askConductorGate'
import { LightbulbMark } from '../ui/LightbulbMark'
import askMarkUrl from '../../assets/aicc-code-conductor.svg'
import { ItemMenu, type MenuAt } from '../ui/ItemMenu'
import { dockRowMenu } from './sidebarMenus'
import HideDockFeatureDialog, { type DockFeature } from '../HideDockFeatureDialog'
import { HarnessPill, ProviderMark, harnessName } from './Badges'
import { Cap } from '../ui/Cap'
import { PagePortal } from '../ui/PagePortal'
import { AskBox } from '../ask/AskBox'

/**
 * The sidebar dock: Ask Conductor, and the tip of the day beneath it.
 *
 * The separation from project sessions is positional, not structural: Ask is a
 * real session with a real tab like any other, it just does not belong in your
 * project list because you did not create it and it is not about your code. It
 * sits below a divider, pinned under the scrolling session list.
 *
 * Tips moved here out of the per-session header (where they were a pill with
 * room for an icon and nothing else, competing with the account and notes
 * controls, and in a different place depending on which session was in front).
 * In the dock the trigger is always in the same place and wide enough to carry
 * the tip itself plus how many are new. The two rows are siblings because both
 * are "the app talking to you" rather than "your work" -- Ask in the brand
 * colour, tips in peach, so they read as a pair and not as duplicates.
 *
 * Either row can be hidden from its own right-click menu. That turns the
 * FEATURE off, not just the row (see HideDockFeatureDialog), and Settings ->
 * General is the way back.
 *
 * 2.1.3-beta.45 (GUIDE45): a press on the Ask card opens a field under it and
 * the answer stands there (components/ask/AskBox.tsx); Open as a session does
 * what the card did before. The collapsed rail has no room for the box, so its
 * mark still opens the session.
 *
 * 2.1.3-beta.33 lane SB: both are foot cards, as the approved "Sidebar and
 * title bar" mockup v8 draws them (canvas 5b62f2d2c19a90a247b94b0e, .fcard):
 * the session card's surface, line and rhythm. Ask is its name and, while
 * both assistants are on, the one it runs on; no subtitle (review finding
 * 11). The tip card is the tip, then one pill: how many are new, and Next.
 */

interface Props {
  /** Collapsed icon rail: no label, just the marks. */
  collapsed?: boolean
  /** Bring the sessions view forward after opening (the Ask tab is a session
   *  tab, so a page tab would otherwise stay in front of it). */
  onOpened: () => void
  /** True when the sessions view is showing and the Ask session is the active tab. */
  isActive: boolean
  /** Toggle the tip card anchored to this pill. Absent means the host has no
   *  tip card to raise, in which case the tip row is not rendered at all -- a
   *  trigger that does nothing is worse than no trigger. */
  onShowTip?: () => void
}

export default function AskConductorDock({ collapsed, onOpened, isActive, onShowTip }: Props) {
  const askSession = useSessionBesidesFigures(findAskSession)
  // Ask runs on the assistant that is on: with neither on it cannot open, and
  // the row says so instead of doing nothing. Read live from the settings, so
  // the launcher's own "off" error is not shown twice, nor left behind once a
  // switch is back on.
  const askBlocked = useAskConductorBlocked()
  const storedError = useAskErrorStore((s) => s.error)
  const error = storedError === ASK_CLAUDE_OFF ? null : storedError
  // Liveness, not existence: a session whose PTY has exited stays in the list,
  // so `!!askSession` painted the dot and promised "go to the open session"
  // for a tab showing nothing but [Process exited].
  const running = askSessionIsLive(askSession)
  // P4.3 (OD27 M4, option B): while both assistants are on, the row wears the
  // type badge of the one Ask runs on -- the open tab's, which keeps the
  // assistant it started on, else the one the next start uses.
  const choiceShown = useAskConductorChoiceShown()
  const nextProvider = useAskConductorProvider()
  const badgeProvider = !choiceShown ? null : running ? (askSession?.provider === 'codex' ? 'codex' : 'claude') : nextProvider
  // The carrier's one-line notices (main raises them; P4.3), and the question
  // the one on show is about, kept so it is not lost (shownAsk).
  const notice = useAskNoticeStore((s) => shownAsk(s).notice)
  const kept = useAskNoticeStore((s) => shownAsk(s).kept)
  const dismissNotice = useAskNoticeStore((s) => s.dismiss)
  React.useEffect(() => { listenForAskNotices() }, [])
  const keptForNotice = notice?.kind === 'not-delivered' && kept && kept.sessionId === notice.sessionId ? kept.question : null
  const waiting = notice?.kind === 'waiting'
  const canCancel = notice?.kind === 'waiting' && notice.cancel === true
  const noticeLine = notice ? askNoticeText(notice, waiting && askSession?.id === notice.sessionId ? waitingName([askSession], [askSession.id]) : undefined) : null
  const cancelWaiting = () => { if (waiting && kept) cancelAsk(kept.sessionId, kept.question) }
  // #853: a question that may already be at the session is not sent again.
  const mayBeSent = notice?.kind === 'not-delivered' && notice.typed === true

  // Absent means shown: an install that predates the setting must not silently
  // lose either entry point on upgrade.
  const showAsk = useSettingsStore((s) => s.settings.showAskConductor ?? true)
  const showTips = useSettingsStore((s) => s.settings.showTips ?? true)
  const updateSettings = useSettingsStore((s) => s.updateSettings)

  const tracking = useTipsStore((s) => s.tracking)
  const currentTipId = useTipsStore((s) => s.currentTipId)
  const silenced = useTipsStore((s) => s.silencedUntilRestart)
  // Derived OUTSIDE the selector on purpose: getCurrentTip() builds a fresh
  // { tip, content } object every call, so selecting it directly would fail
  // zustand's Object.is check on every store touch and re-render for ever. Its
  // only inputs are the two values already selected above.
  const currentTip = React.useMemo(
    () => (currentTipId ? useTipsStore.getState().getCurrentTip() : null),
    [currentTipId, tracking],
  )

  const [menu, setMenu] = useState<{ feature: DockFeature; at: MenuAt } | null>(null)
  const [confirming, setConfirming] = useState<DockFeature | null>(null)

  const openMenu = (feature: DockFeature) => (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ feature, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } })
  }

  const hide = (feature: DockFeature) => {
    setConfirming(null)
    void updateSettings(feature === 'tips' ? { showTips: false } : { showAskConductor: false })
    // Tips are switched OFF, not merely unmounted: drop the tip already picked
    // for this launch so nothing can raise it from another entry point, and so
    // re-enabling starts from a clean slate rather than a stale selection.
    if (feature === 'tips') useTipsStore.getState().silenceUntilRestart()
  }

  // Its name, and what a click does; while it cannot open, why (a reason is
  // a hover). No subtitle and no explaining line (review finding 11, #565).
  const askTitle = askBlocked ? ASK_CLAUDE_OFF : running ? `Open ${ASK_LABEL}` : ASK_LABEL
  // The collapsed rail has no room for the notice line, so it rides the
  // tooltip there.
  const collapsedTitle = noticeLine ? `${askTitle}. ${noticeLine}` : askTitle

  // The card's box, under it. Closed, the cursor goes back to the card.
  const [asking, setAsking] = useState(false)
  const cardRef = useRef<HTMLButtonElement>(null)
  const closeBox = () => {
    setAsking(false)
    cardRef.current?.focus()
  }
  // What the card did before it had a box: the Ask tab, the one open or a new one.
  const openSession = () => {
    if (askBlocked) return
    setAsking(false)
    void launchAskConductor().then((id) => { if (id) onOpened() })
  }
  const press = () => {
    if (askBlocked) return
    setAsking((was) => !was)
  }
  const sendAgain = () => {
    if (!keptForNotice || askBlocked) return
    dismissNotice()
    void launchAskConductor(keptForNotice).then((id) => { if (id) onOpened() })
  }
  const copyKept = () => {
    if (keptForNotice) void navigator.clipboard?.writeText(keptForNotice).catch(() => {})
  }
  // With the card out of sight (Show Ask Conductor off, or the rail), a question waiting or not sent is told in the Ask
  // tab's own notice, never in both places: it is taken back when the card shows again or the notice here is over.
  const untold = (!showAsk || collapsed) && notice && notice.kind !== 'removed' ? notice : null
  React.useEffect(() => {
    if (!untold) return
    // The keyboard goes back to the Ask tab's terminal after a press here, as after a prompt button.
    const andBack = (run: () => void) => () => { run(); window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: untold.sessionId } })) }
    usePasteHintStore.getState().notify(untold.sessionId, untold.kind === 'waiting'
      ? { text: noticeLine!, tone: 'info', ms: null, origin: 'ask', ...(canCancel ? { action: { label: TOAST_WORDS.cancel, run: andBack(cancelWaiting) } } : {}) }
      : {
          text: askNoticeShort(untold), title: askNoticeText(untold), tone: untold.kind === 'went' ? 'info' : 'needs', ms: null, origin: 'ask', onDismiss: dismissNotice,
          ...(keptForNotice ? { copy: keptForNotice } : {}),
          ...(keptForNotice && !mayBeSent && !askBlocked ? { action: { label: TOAST_WORDS.sendAgain, run: andBack(sendAgain) } } : {}),
        })
    return () => usePasteHintStore.getState().resolve(untold.sessionId, 'ask')
  }, [untold, askBlocked])
  // The harness pill every page draws (Badges.tsx HarnessPill): the logo
  // alone, in its colour.
  const typeBadge = badgeProvider && (
    <span data-ux-id="sidebar-ask-type-badge" className="ask-h">
      <HarnessPill harness={badgeProvider} mark label={harnessName(badgeProvider)} logoTestId={`type-badge-${badgeProvider}`} />
    </span>
  )
  // aria-disabled, not `disabled`: a disabled button gets no right-click, and
  // the row's right-click menu (hide the feature) must still work while off.
  const offStyle = askBlocked ? ' opacity-60 cursor-not-allowed' : ''

  // The tip row needs somewhere to send the click, tips switched on, a tip that
  // has actually been picked, and content that still resolves. `silenced` is the
  // "not now" the user chose in the modal -- honoured until the next launch.
  const tipReady = !!onShowTip && showTips && !silenced && !!currentTipId && !!currentTip
  const unseen = showTips ? countUnseenTips(tracking) : 0
  // Next: the tip on screen is stamped as shown, so a tip still new is one
  // Next can bring; with none left, there is no Next to press.
  const nextTip = () => useTipsStore.getState().pickNextTip()

  // THE stamp. A tip counts as shown when it reaches the screen, and this row is
  // where that happens -- picking one two seconds after launch is not showing it
  // (see pickNextTip). Rendering here means the sidebar is open, the dock is
  // mounted and the row passed every gate above, which is as close to "the user
  // could see it" as the renderer can honestly get.
  React.useEffect(() => {
    if (tipReady && currentTipId) useTipsStore.getState().markTipShown(currentTipId)
  }, [tipReady, currentTipId])

  // Nothing left to dock: skip the divider and the padding too, rather than
  // leaving an empty bordered strip at the bottom of the rail.
  if (!showAsk && !tipReady) return null

  const shell = (children: React.ReactNode) => (
    <div
      data-ux-id="sidebar-dockzone"
      className={collapsed ? 'shrink-0 p-2 border-t mt-auto' : 'dock'}
      style={collapsed ? { borderColor: 'var(--border-subtle)' } : undefined}
    >
      {children}
    </div>
  )

  // On the page itself: the dock is a size container (styles.css .dock), and
  // these are `fixed` (the one menu part draws itself there).
  const menus = (
    <>
      {menu && (
        <ItemMenu
          label={menu.feature === 'tips' ? 'Tips' : ASK_LABEL}
          items={dockRowMenu({ name: menu.feature === 'tips' ? 'tips' : ASK_LABEL, onHide: () => { setConfirming(menu.feature); setMenu(null) } })}
          at={menu.at}
          onClose={() => setMenu(null)}
          attrs={{ 'ux-id': 'dock-row-menu' }}
        />
      )}
      <PagePortal>
        {confirming && (
          <HideDockFeatureDialog
            feature={confirming}
            onConfirm={() => hide(confirming)}
            onCancel={() => setConfirming(null)}
          />
        )}
      </PagePortal>
    </>
  )

  if (collapsed) {
    return shell(
      <div className="flex flex-col items-center gap-1.5">
        {showAsk && (
          <button
            type="button"
            data-ux-id="sidebar-ask-pill"
            onClick={openSession}
            onContextMenu={openMenu('ask')}
            title={collapsedTitle}
            aria-label={collapsedTitle}
            aria-disabled={askBlocked || undefined}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors focus-ring relative${offStyle}`}
            style={{
              background: `color-mix(in srgb, var(--brand) ${isActive ? 22 : 13}%, transparent)`,
              border: '1px solid color-mix(in srgb, var(--brand) 42%, transparent)',
            }}
          >
            {/* The aicc-code-conductor mark (owner branding, #586). Drawn a step
                larger than the BrandMark it replaced: the master leaves wide
                transparent padding around the art, so at the old 16px the
                visible brackets shrank to ~10px. */}
            <img src={askMarkUrl} alt="" aria-hidden className="w-6 h-6" draggable={false} />
            {running && (
              <span
                className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--status-success)' }}
                aria-hidden
              />
            )}
          </button>
        )}
        {tipReady && (
          <button
            type="button"
            data-ux-id="sidebar-tip-pill"
            data-testid="sidebar-tip-pill"
            onClick={onShowTip}
            onContextMenu={openMenu('tips')}
            title={currentTip!.content.shortText}
            aria-label={`Tip. ${currentTip!.content.shortText}`}
            className="w-8 h-8 flex items-center justify-center rounded-lg transition-colors focus-ring relative"
            style={{
              background: 'color-mix(in srgb, var(--accent-tip) 13%, transparent)',
              border: '1px solid color-mix(in srgb, var(--accent-tip) 42%, transparent)',
              color: 'var(--accent-tip)',
            }}
          >
            <LightbulbMark className="w-4 h-4" />
            {unseen > 0 && (
              // The collapsed rail has no room for the count, so it degrades to
              // a presence dot -- the number is in the expanded row.
              <span
                className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--accent-tip)' }}
                aria-hidden
              />
            )}
          </button>
        )}
        {menus}
      </div>,
    )
  }

  return shell(
    <>
      {showAsk && (
        <>
          <button
            ref={cardRef}
            type="button"
            data-ux-id="sidebar-ask-pill"
            data-testid="sidebar-ask-card"
            onClick={press}
            onContextMenu={openMenu('ask')}
            title={askTitle}
            aria-disabled={askBlocked || undefined}
            aria-expanded={asking && !askBlocked}
            data-on={isActive ? '' : undefined}
            className={`ask fcard focus-ring${offStyle}`}
          >
            <img src={askMarkUrl} alt="" aria-hidden className="ask-mark" draggable={false} />
            <span className="ask-t" data-ux-id="sidebar-ask-name">{ASK_LABEL}</span>
            {typeBadge}
            {running && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: 'var(--status-success)' }}
                title="Running"
                aria-label="Running"
              />
            )}
          </button>
          {asking && !askBlocked && <AskBox place="sidebar" autoFocus onClose={closeBox} onOpenSession={openSession} />}
          {/* `help:workspace` fails closed to null when the resources directory
              cannot be written. Every entry point routes through this one dock, so
              this is the single place a silent no-op becomes visible. */}
          {askBlocked && (
            <p data-ux-id="sidebar-ask-off" className="px-1 text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              {ASK_CLAUDE_OFF}
            </p>
          )}
          {error && (
            <p data-ux-id="sidebar-ask-error" className="px-1 text-[10px] leading-snug" style={{ color: 'var(--status-danger)' }}>
              {error}
            </p>
          )}
          {noticeLine && (
            <div data-ux-id="sidebar-ask-notice" className="px-1 text-[10px] leading-snug" style={{ color: waiting || notice?.kind === 'went' ? 'var(--text-secondary)' : 'var(--status-warning)' }}>
              <p data-ux-id="sidebar-ask-notice-line">{noticeLine}</p>
              {keptForNotice && (
                <p
                  data-ux-id="sidebar-ask-notice-question"
                  className="truncate"
                  style={{ color: 'var(--text-muted)' }}
                  title={keptForNotice}
                >
                  &quot;{keptForNotice}&quot;
                </p>
              )}
              <span className="flex gap-2 mt-0.5">
                {keptForNotice && !mayBeSent && (
                  <button type="button" data-ux-id="sidebar-ask-notice-send" onClick={sendAgain} disabled={askBlocked} className="underline focus-ring disabled:opacity-50" style={{ color: 'var(--text-secondary)' }}>
                    Send again
                  </button>
                )}
                {keptForNotice && (
                  <button type="button" data-ux-id="sidebar-ask-notice-copy" onClick={copyKept} className="underline focus-ring" style={{ color: 'var(--text-secondary)' }}>
                    Copy
                  </button>
                )}
                {(!waiting || canCancel) && (
                  <button type="button" data-ux-id={waiting ? 'sidebar-ask-notice-cancel' : 'sidebar-ask-notice-dismiss'} onClick={waiting ? cancelWaiting : dismissNotice} className="underline focus-ring" style={{ color: 'var(--text-secondary)' }}>
                    {waiting ? TOAST_WORDS.cancel : 'Dismiss'}
                  </button>
                )}
              </span>
            </div>
          )}
        </>
      )}

      {tipReady && (
        // The card IS the tip (#361): a click or Enter opens it (TipCard,
        // anchored here). Its pill: how many are new, then Next.
        <div
          role="button"
          tabIndex={0}
          data-ux-id="sidebar-tip-pill"
          data-testid="sidebar-tip-pill"
          onClick={onShowTip}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
            e.preventDefault()
            onShowTip!()
          }}
          onContextMenu={openMenu('tips')}
          title={currentTip!.content.shortText}
          className="tip fcard focus-ring"
        >
          <LightbulbMark className="tip-ico" />
          {/* Two lines where the panel is wide, three at the width it opens
              at: a tip is never cut. */}
          <span data-ux-id="sidebar-tip-text" className="tip-t">
            {currentTip!.content.shortText}
          </span>
          {/* The tip card's mark for a tip about one assistant alone (the
              owner's 2026-10-04 answer), so the row says it too. */}
          {currentTip!.tip.provider && (
            <ProviderMark providerId={currentTip!.tip.provider} size={14} title={TIP_PROVIDER_NAMES[currentTip!.tip.provider]} />
          )}
          {unseen > 0 && (
            <span className="tip-pill">
              <Cap label={`${unseen} new tip${unseen === 1 ? '' : 's'}`}>
                <span
                  data-ux-id="sidebar-tip-count"
                  className="tip-n"
                  title={`${unseen} new`}
                  aria-label={`${unseen} new tip${unseen === 1 ? '' : 's'}`}
                >
                  {unseen}
                </span>
                <button
                  type="button"
                  className="tip-next"
                  data-ux-id="sidebar-tip-next"
                  data-testid="sidebar-tip-next"
                  title="Next"
                  aria-label="Next tip"
                  onClick={(e) => { e.stopPropagation(); nextTip() }}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M3.5 1.5L7 5l-3.5 3.5" />
                  </svg>
                </button>
              </Cap>
            </span>
          )}
        </div>
      )}

      {menus}
    </>,
  )
}
