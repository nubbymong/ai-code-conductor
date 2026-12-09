import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Session } from '../../stores/sessionStore'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useMenuOccludesNativePanes } from '../../stores/paneOcclusionStore'
import { CompactViewItem } from './CompactView'
import { placeMenu, type MenuPlacement } from '../../utils/menuPlacement'
import type { SwitchAccountItem } from '../../utils/switchAccountItems'
import { useSwitchList } from '../switch-account/useSwitchList'
import { switchGroups } from '../switch-account/model'
import { GroupHead, ResetHours, RowDot, RowName, RowTick, SharePill, useRowColour } from '../switch-account/SwitchRows'
import { useSwitchDialogStore } from '../switch-account/SwitchAccountDialog'
import { OTHER_ACCOUNTS, SWITCH_ACCOUNT } from '../accounts/words'
import { pinMenuLabel, PIN_WHILE_RUNNING_HINT, WATCHDOG_CHECK_ITEMS, WATCHDOG_RUNTIME_HINT, WATCHDOG_UNAVAILABLE_HINT } from './sessionsPanelState'

export type WatchdogCheckKey = 'rateLimit' | 'overload' | 'safeguard'

/** The items the arrow keys step through: every enabled menu item that is
 *  showing (those inside the folded Switch account list are not). */
function menuItems(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')].filter((el) => !el.closest('[data-open="false"]'))
}

interface SessionContextMenuProps {
  x: number
  y: number
  session: Session
  hasGroup: boolean
  onRename: () => void
  onRemoveFromGroup: () => void
  onClose: () => void
  onDismiss: () => void
  /** Pin/unpin the session's CONFIG to Quick Start (design pass 2026-08-24).
   *  Absent for config-less sessions (Ask, adopted shells) — item hidden. The
   *  hint notes the deferral: a running pin quick-starts after close. */
  configPinned?: boolean
  onPinConfig?: () => void
  /** Multi-account switch: gated by the caller. When false the item is hidden. */
  canSwitchAccount?: boolean
  /** The Switch Account sub-chooser's rows, for the session's provider
   *  (utils/switchAccountItems: Claude's profiles, or a Codex session's
   *  Codex accounts; P3.6). */
  switchItems?: SwitchAccountItem[]
  /** Switch this session to the chosen account (a Claude profile id, or a
   *  registry account id). No-op upstream when it equals the current account. */
  onSwitchAccount?: (accountId: string | undefined) => void
  /** #216: open claude.ai artifacts as THIS session's account. Hidden when undefined. */
  onOpenArtifacts?: () => void
  /** #216: acquire this account's claude.ai web session (opens the system browser). */
  onAuthenticateWeb?: () => void
  /** #216: sign the CODE session in — writes /login into this session's own terminal. */
  onSignInCode?: () => void
  /** True when this account already holds a claude.ai web session; drives the
   *  artifacts item's enabled state and the wording of the authenticate item. */
  hasWebSession?: boolean
  /** True when this account's Claude Code CLI is already signed in; disables the
   *  "Sign in to Claude Code" item so it isn't offered when it would be a no-op. */
  codeSignedIn?: boolean
  /** WP2: Claude Code is off (or main did not check its sign-in): no sign-in
   *  is offered, and the menu says why instead. */
  codeNotChecked?: { label: string; reason: string }
  /** #605: the session's LIVE watchdog checks. Undefined when no watcher is
   *  armed for this session (master switch off, or a session type that never
   *  arms one) -- the whole block is hidden then, rather than offering toggles
   *  that would do nothing. */
  watchdogChecks?: Record<WatchdogCheckKey, boolean>
  /** #605: flip one check for THIS running session. Runtime only. */
  onToggleWatchdogCheck?: (key: WatchdogCheckKey) => void
  /** P3.10: checks this session's CLI has no patterns for: shown off, not switchable. */
  watchdogUnavailable?: WatchdogCheckKey[]
  /** WP2 PR 4, P4.6 (row 58): sign THIS Codex session's own account in to
   *  chatgpt.com, in a sign-in window. Shown on a Codex row only. */
  onCodexWebSignIn?: () => void
  /** True when that account already holds a chatgpt.com web session. */
  codexWebSignedIn?: boolean
  /** Why the account's chatgpt.com sign-in is unavailable (its records were
   *  written by a newer version of the app): shown instead of the item. */
  codexWebUnavailable?: string | null
}

export default function SessionContextMenu({
  x, y, session, hasGroup, onRename, onRemoveFromGroup, onClose, onDismiss,
  configPinned, onPinConfig,
  canSwitchAccount, switchItems, onSwitchAccount,
  onOpenArtifacts, onAuthenticateWeb, onSignInCode, hasWebSession, codeSignedIn, codeNotChecked,
  watchdogChecks, onToggleWatchdogCheck, watchdogUnavailable,
  onCodexWebSignIn, codexWebSignedIn, codexWebUnavailable,
}: SessionContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  useClickOutside(menuRef, onDismiss)
  // Native panes (browser, artifacts) paint above HTML: step them aside while this menu is open.
  useMenuOccludesNativePanes()
  // 2.1.3-beta.33 (#550, the approved mockup v3): the account list opens
  // with the menu.
  const [accountOpen, setAccountOpen] = useState(true)
  const switchListId = useId()
  const switchItemRef = useRef<HTMLButtonElement>(null)
  const focusFirstRow = useRef(false)
  // The menu has the keyboard as it opens (the approved mockup v3: Up and
  // Down step through the items, Right opens the account list and Left
  // folds it, Escape or Tab closes the menu); the focus goes back where it
  // was unless something else has taken it by then (Rename's field).
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null
    menuRef.current?.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      if (was && was.isConnected && (!now || now === document.body)) was.focus({ preventScroll: true })
    }
  }, [])
  // Right on Switch account while the list is folded: it opens, and the
  // first account has the focus.
  useEffect(() => {
    if (!accountOpen || !focusFirstRow.current) return
    focusFirstRow.current = false
    menuItems(menuRef.current).find((el) => el.closest('[data-testid="session-ctx-switch-list"]'))?.focus()
  }, [accountOpen])
  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const k = e.key
    if (k === 'Tab') { e.preventDefault(); onDismiss(); return }
    const items = menuItems(menuRef.current)
    const cur = document.activeElement as HTMLElement | null
    const switchItem = switchItemRef.current
    if (k === 'ArrowRight' && switchItem && cur === switchItem) {
      e.preventDefault()
      if (accountOpen) menuItems(menuRef.current).find((el) => el.closest('[data-testid="session-ctx-switch-list"]'))?.focus()
      else { focusFirstRow.current = true; setAccountOpen(true) }
      return
    }
    if (k === 'ArrowLeft' && switchItem && cur && (cur === switchItem || cur.closest('[data-testid="session-ctx-switch-list"]'))) {
      e.preventDefault()
      switchItem.focus()
      setAccountOpen(false)
      return
    }
    const i = cur ? items.indexOf(cur) : -1
    let to: number | null = null
    if (k === 'ArrowDown') {
      // Before anything in the menu has the keyboard, Down starts at the
      // first account it can switch to.
      const first = items.findIndex((el) => el.getAttribute('role') === 'menuitemradio' && el.getAttribute('aria-checked') !== 'true')
      to = i < 0 ? (first >= 0 ? first : 0) : (i + 1) % items.length
    } else if (k === 'ArrowUp') to = i <= 0 ? items.length - 1 : i - 1
    else if (k === 'Home') to = 0
    else if (k === 'End') to = items.length - 1
    if (to === null || !items[to]) return
    e.preventDefault()
    items[to].focus()
  }

  const showSwitch = !!canSwitchAccount && !!switchItems && switchItems.length > 1 && !!onSwitchAccount
  // The tab's Switch Account list, from the Accounts page's own model
  // (switch-account/useSwitchList): read only while the item is offered.
  const switchList = useSwitchList(showSwitch ? session : null)
  const menuGroups = switchList ? switchGroups(switchList.rows, true) : []
  const colourOf = useRowColour()

  // WP2 PR 4, P4.6 (row 58): Claude's account items act on a Claude account's
  // claude.ai session and Claude Code sign-in. In a Codex session they acted on
  // ANOTHER account, the primary Claude profile (the #216 fallback; P3.6 V5),
  // so a Codex row never shows them, whatever the caller passes. Open artifacts
  // has no Codex replacement until the artifacts record (completion plan,
  // P4.6, a section 19 record the owner signs) decides one: Codex has no
  // artifacts equivalent on either supported version (P3.1 answer 11).
  const claudeAccountItems = (session.provider ?? 'claude') === 'claude'
  const openArtifactsItem = claudeAccountItems ? onOpenArtifacts : undefined
  const authenticateWebItem = claudeAccountItems ? onAuthenticateWeb : undefined
  const signInCodeItem = claudeAccountItems ? onSignInCode : undefined
  // P4.6 (row 58): a Codex row's own web-session item, its account the one the
  // session runs under. Never on a Claude row, whatever the caller passes.
  const codexWebItem = session.provider === 'codex' ? onCodexWebSignIn : undefined

  // Keep the menu inside the window. This one is the tallest in the app and
  // still grows -- the #605 Watchdog block, and Switch Account expanding to one
  // row per account -- so opened low in the sidebar its bottom items used to
  // land off-screen with no way to reach them.
  //
  // useLayoutEffect, so the measure-and-reposition happens before paint rather
  // than as a visible jump. Height is read from scrollHeight (full content, not
  // the capped box) so a second pass cannot progressively shrink the menu, and
  // the update is skipped when nothing moved, which is what stops the measure
  // -> setState -> measure loop.
  const [placement, setPlacement] = useState<MenuPlacement | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const el = menuRef.current
      if (!el) return
      const next = placeMenu({
        x,
        y,
        width: el.offsetWidth,
        height: el.scrollHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      })
      setPlacement((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight
          ? prev
          : next,
      )
    }
    measure()
    // A resize (or a maximise) while the menu is open moves the edges under it.
    window.addEventListener('resize', measure)
    // ADR-009: a dep list cannot carry this. Only accountOpen is local state --
    // every other thing that adds rows arrives as a PROP and can land after the
    // first measure, watchdogChecks above all (main pushes it asynchronously, so
    // a menu measured before the watcher reports then grows a header, three
    // toggles and a hint). With a stale placement the extra rows fall off-screen
    // WITH the scrollbar that would have rescued them -- this bug, re-entered
    // through the back door. Observing the element covers every source of growth,
    // including ones added later. Applying maxHeight changes the border box but
    // not scrollHeight, and an unchanged placement returns the previous object,
    // so the observer cannot drive a render loop.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    if (ro && menuRef.current) ro.observe(menuRef.current)
    return () => {
      window.removeEventListener('resize', measure)
      ro?.disconnect()
    }
  }, [x, y, accountOpen])

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Session"
      tabIndex={-1}
      onKeyDown={onMenuKeyDown}
      className="fixed z-50 rounded-lg shadow-xl py-1 min-w-[180px] max-w-[300px] outline-none [&_button:focus-visible]:bg-[var(--surface-overlay)] [&_button:focus-visible]:outline-none"
      style={{
        left: placement?.left ?? x,
        top: placement?.top ?? y,
        // Only once measured: an unset cap on the first pass is what lets
        // scrollHeight report the menu's natural height.
        maxHeight: placement?.maxHeight,
        overflowY: 'auto',
        background: 'var(--surface-raised)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <button role="menuitem"
        onClick={onRename}
        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
        style={{ color: 'var(--text-primary)' }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M8.5 1.5l2 2-7 7H1.5v-2z"/></svg>
        Rename
      </button>
      {onPinConfig && (
        <>
          <button role="menuitem"
            onClick={onPinConfig}
            className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
            style={{ color: 'var(--text-primary)' }}
            data-testid="session-ctx-pin"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--status-warning)' }} aria-hidden>
              <path d="M13 2L3 14h7l-1 8 11-13h-8z" />
            </svg>
            {pinMenuLabel(configPinned)}
          </button>
          {!configPinned && (
            <div className="px-3 pb-1 pl-8 text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              {PIN_WHILE_RUNNING_HINT}
            </div>
          )}
        </>
      )}
      {watchdogChecks && onToggleWatchdogCheck && (
        <div className="border-t mt-1 pt-1" style={{ borderColor: 'var(--border-subtle)' }} data-testid="session-ctx-watchdog">
          <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Watchdog auto-retry
          </div>
          {WATCHDOG_CHECK_ITEMS.map(({ key, label }) => {
            const unavailable = watchdogUnavailable?.includes(key) === true
            return (
            <button
              key={key}
              onClick={() => onToggleWatchdogCheck(key)}
              role="menuitemcheckbox"
              aria-checked={watchdogChecks[key]}
              aria-disabled={unavailable || undefined}
              disabled={unavailable}
              title={unavailable ? WATCHDOG_UNAVAILABLE_HINT : undefined}
              className={`w-full text-left px-3 py-1.5 text-xs transition-colors flex items-center gap-2${unavailable ? ' cursor-default' : ' hover:bg-[var(--surface-overlay)]'}`}
              style={{ color: unavailable ? 'var(--text-muted)' : 'var(--text-primary)' }}
              data-testid={`session-ctx-watchdog-${key}`}
            >
              <span
                className="w-3 h-3 rounded-sm flex items-center justify-center shrink-0"
                style={{
                  border: '1px solid var(--border-subtle)',
                  background: watchdogChecks[key] ? 'var(--status-success)' : 'transparent',
                }}
                aria-hidden
              >
                {watchdogChecks[key] && (
                  <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="var(--surface-raised)" strokeWidth="1.6">
                    <path d="M1 4l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              {unavailable ? `${label} (not available)` : label}
            </button>
            )
          })}
          <div className="px-3 pb-1 pl-8 text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            {WATCHDOG_RUNTIME_HINT}
          </div>
        </div>
      )}
      {hasGroup && (
        <button role="menuitem"
          onClick={onRemoveFromGroup}
          className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
          style={{ color: 'var(--text-primary)' }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
            <path d="M4 6h4" strokeLinecap="round"/>
            <rect x="1" y="1" width="10" height="10" rx="1.5"/>
          </svg>
          Remove from Group
        </button>
      )}

      {/* #216: account actions, reachable from the session itself. If artifacts
          will not open, the fix is the next item down rather than a trip to
          Settings — which is the whole reason these live here. */}
      {(openArtifactsItem || authenticateWebItem || signInCodeItem) && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          {openArtifactsItem && (
            <button role="menuitem"
              onClick={() => { openArtifactsItem(); onDismiss() }}
              disabled={!hasWebSession}
              title={hasWebSession ? 'Open this account’s artifacts on claude.ai' : 'Authenticate claude.ai first'}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] disabled:opacity-40 disabled:hover:bg-transparent transition-colors flex items-center gap-2"
              style={{ color: 'var(--text-primary)' }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
                <rect x="1.5" y="2" width="9" height="8" rx="1.2"/>
                <path d="M1.5 4.5h9" strokeLinecap="round"/>
              </svg>
              Open artifacts
            </button>
          )}
          {authenticateWebItem && (
            <button role="menuitem"
              onClick={() => { authenticateWebItem(); onDismiss() }}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
              style={{ color: 'var(--text-primary)' }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
                <circle cx="6" cy="6" r="4.5"/>
                <path d="M1.5 6h9M6 1.5c1.5 1.6 1.5 7.4 0 9M6 1.5c-1.5 1.6-1.5 7.4 0 9" strokeLinecap="round"/>
              </svg>
              {hasWebSession ? 'Re-authenticate claude.ai...' : 'Authenticate claude.ai...'}
            </button>
          )}
          {signInCodeItem && codeNotChecked && (
            <div
              className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 opacity-60"
              style={{ color: 'var(--text-primary)' }}
              title={codeNotChecked.reason}
              data-testid="session-menu-claude-code-not-checked"
            >
              {codeNotChecked.label}
            </div>
          )}
          {signInCodeItem && !codeNotChecked && (
            <button role="menuitem"
              onClick={() => { if (codeSignedIn) return; signInCodeItem(); onDismiss() }}
              disabled={codeSignedIn}
              title={codeSignedIn ? 'Already signed in to Claude Code for this account' : 'Runs /login in this session’s terminal'}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] disabled:opacity-40 disabled:hover:bg-transparent transition-colors flex items-center gap-2"
              style={{ color: 'var(--text-primary)' }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
                <path d="M7 1.5h2.5a1 1 0 011 1v7a1 1 0 01-1 1H7" strokeLinecap="round"/>
                <path d="M5 8.5L7.5 6 5 3.5M7.5 6H1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              {codeSignedIn ? 'Signed in to Claude Code' : 'Sign in to Claude Code'}
            </button>
          )}
        </>
      )}

      {codexWebItem && codexWebUnavailable && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <div className="px-3 py-1.5 text-xs" style={{ color: 'var(--text-muted)' }} data-testid="session-ctx-codex-web-unavailable">
            {`chatgpt.com: ${codexWebUnavailable}`}
          </div>
        </>
      )}
      {codexWebItem && !codexWebUnavailable && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <button role="menuitem"
            onClick={() => { codexWebItem(); onDismiss() }}
            title={codexWebSignedIn ? 'This account is signed in to chatgpt.com. To use a different chatgpt.com sign-in, sign out of chatgpt.com first (its line on the Accounts page)' : 'Sign this account in to chatgpt.com, in a sign-in window'}
            className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
            style={{ color: 'var(--text-primary)' }}
            data-testid="session-ctx-codex-web"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
              <circle cx="6" cy="6" r="4.5"/>
              <path d="M1.5 6h9M6 1.5c1.5 1.6 1.5 7.4 0 9M6 1.5c-1.5 1.6-1.5 7.4 0 9" strokeLinecap="round"/>
            </svg>
            {codexWebSignedIn ? 'Sign in to chatgpt.com again...' : 'Sign in to chatgpt.com...'}
          </button>
        </>
      )}

      {showSwitch && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <button role="menuitem"
            ref={switchItemRef}
            onClick={() => setAccountOpen((o) => !o)}
            aria-expanded={accountOpen}
            aria-controls={switchListId}
            className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
            style={{ color: 'var(--text-primary)' }}
            data-testid="session-ctx-switch"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
              <circle cx="6" cy="4" r="2.2"/>
              <path d="M1.8 10.5c0-2 1.9-3.3 4.2-3.3s4.2 1.3 4.2 3.3" strokeLinecap="round"/>
            </svg>
            <span className="flex-1">{SWITCH_ACCOUNT}</span>
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden
              className="transition-transform duration-150 motion-reduce:transition-none" style={{ color: 'var(--text-muted)', transform: accountOpen ? 'rotate(90deg)' : undefined }}>
              <path d="M3.5 1.5L7 5 3.5 8.5"/>
            </svg>
          </button>
          {/* 2.1.3-beta.33 (#550, the approved mockup v3): the accounts signed
              in on the tab's machine, Not in use then In use, the least used
              first, each with its share and the hours to its reset; then
              "Other accounts..." opens the dialog with every account. The
              list folds with a short height change (none with reduced motion). */}
          <div
            id={switchListId}
            role="group"
            aria-label={SWITCH_ACCOUNT}
            className="grid transition-[grid-template-rows] duration-150 motion-reduce:transition-none"
            style={{ gridTemplateRows: accountOpen ? '1fr' : '0fr' }}
            data-testid="session-ctx-switch-list"
            data-open={accountOpen ? 'true' : 'false'}
          >
            <div className="min-h-0 overflow-hidden" style={{ visibility: accountOpen ? 'visible' : 'hidden' }}>
              {menuGroups.map((g, gi) => (
                <React.Fragment key={g.id}>
                  {gi > 0 && <div className="my-1 ml-[30px] border-t" style={{ borderColor: 'var(--border-subtle)' }} />}
                  <div role="group" aria-labelledby={`session-ctx-switch-group-${g.id}-head`} data-testid={`session-ctx-switch-group-${g.id}`}>
                    <GroupHead id={g.id} inset="pl-[30px] pr-3" testId={`session-ctx-switch-group-${g.id}-head`} />
                    {g.rows.map((row) => {
                      const colour = colourOf(row)
                      return (
                        <button
                          key={row.key}
                          role="menuitemradio"
                          aria-checked={row.current}
                          aria-disabled={row.current || undefined}
                          tabIndex={accountOpen ? undefined : -1}
                          onClick={() => { if (row.current) return; onSwitchAccount?.(row.id); onDismiss() }}
                          className={`w-full text-left px-3 py-1.5 text-xs transition-colors flex items-center gap-2 ${row.current ? 'cursor-default' : 'hover:bg-[var(--surface-overlay)]'}`}
                          data-testid={`session-ctx-switch-row-${row.id}`}
                        >
                          <RowTick on={row.current} colour={colour} />
                          <RowDot colour={colour} />
                          <RowName row={row} strong={row.current} />
                          <SharePill row={row} testId={`session-ctx-switch-row-${row.id}-week`} />
                          <ResetHours row={row} testId={`session-ctx-switch-row-${row.id}-reset`} />
                        </button>
                      )
                    })}
                  </div>
                </React.Fragment>
              ))}
              {menuGroups.length > 0 && <div className="my-1 ml-[30px] border-t" style={{ borderColor: 'var(--border-subtle)' }} />}
              <button role="menuitem"
                tabIndex={accountOpen ? undefined : -1}
                onClick={() => { onDismiss(); useSwitchDialogStore.getState().open(session.id) }}
                className="w-full text-left pl-[30px] pr-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors"
                style={{ color: 'var(--text-primary)' }}
                data-testid="session-ctx-switch-other"
              >
                {OTHER_ACCOUNTS}
              </button>
            </div>
          </div>
        </>
      )}

      <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
      <button role="menuitem"
        onClick={onClose}
        className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--surface-overlay)] transition-colors flex items-center gap-2"
        style={{ color: 'var(--status-danger)' }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2"><line x1="2" y1="2" x2="10" y2="10"/><line x1="10" y1="2" x2="2" y2="10"/></svg>
        Close Session
      </button>
      <CompactViewItem onDone={onDismiss} separated />
    </div>
  )
}
