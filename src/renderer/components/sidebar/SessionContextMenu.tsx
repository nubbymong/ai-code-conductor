import React from 'react'
import { Session } from '../../stores/sessionStore'
import { ItemMenu, menuLabel, menuRule, type MenuEntry } from '../ui/ItemMenu'
import { asks, MENU_WHY, MENU_WORDS } from '../ui/menuWords'
import { nothingRuns, openRestartWarning, useRestartHeld } from '../../hooks/useRestartInput'
import { RESTART_WORDS } from '../../lib/restartControl'
import type { SwitchAccountItem } from '../../utils/switchAccountItems'
import { openSwitchMenu } from '../switch-account/switchMenuStore'
import { cancelSwitchWait, goWaitingSwitch, useSwitchChoiceStore } from '../../hooks/useSwitchAccount'
import { CANCEL_SWITCH, goesToWords, useSwitchNowEnds, useSwitchWaitsFor, waitingLine } from '../switch-account/switchWait'
import { addressWhereNamedAlike } from '../switch-account/useSwitchNext'
import { SWITCH_ACCOUNT, SWITCH_NOW } from '../accounts/words'
import { pinMenuLabel, WATCHDOG_CHECK_ITEMS, WATCHDOG_UNAVAILABLE_HINT } from './sessionsPanelState'
import { DEFAULT_PROVIDER_ID } from '../../../shared/providers/ids'
import { tryGetRendererProvider } from '../../providers/core'
import { assistantName } from '../../provider-names'

export type WatchdogCheckKey = 'rateLimit' | 'overload' | 'safeguard'

interface SessionContextMenuProps {
  x: number
  y: number
  /** The row it opened on: the menu follows it, and the focus goes back to it. */
  from?: Element
  session: Session
  hasGroup: boolean
  onRename: () => void
  onRemoveFromGroup: () => void
  onClose: () => void
  onDismiss: () => void
  /** Pin/unpin the session's CONFIG to Quick Start (design pass 2026-08-24).
   *  Absent for config-less sessions (Ask, adopted shells) — item hidden. */
  configPinned?: boolean
  onPinConfig?: () => void
  /** Multi-account switch: gated by the caller. When false the item is hidden. */
  canSwitchAccount?: boolean
  /** The accounts Switch account offers, for the session's provider
   *  (utils/switchAccountItems; P3.6): the item stands where the caller's rule
   *  says so and there is a list. */
  switchItems?: SwitchAccountItem[]
  /** #216: open claude.ai artifacts as THIS session's account. Hidden when undefined. */
  onOpenArtifacts?: () => void
  /** #216: acquire this account's claude.ai web session (opens the system browser). */
  onAuthenticateWeb?: () => void
  /** #216: sign the CODE session in — writes /login into this session's own terminal. */
  onSignInCode?: () => void
  /** True when this account already holds a claude.ai web session; drives the
   *  artifacts item's state and the wording of the sign-in item. */
  hasWebSession?: boolean
  /** True when this account's Claude Code CLI is already signed in: its
   *  sign-in is refused, "Signed in", so it isn't offered as a no-op. */
  codeSignedIn?: boolean
  /** WP2: Claude Code is off (or main did not check its sign-in): the sign-in
   *  is refused, and says why. */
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
   *  written by a newer version of the app): its sign-in is refused, with it
   *  as the hover. */
  codexWebUnavailable?: string | null
}

/** What the session menu is built from: the props, the session's harness,
 *  and Switch account while it is offered. */
export type SessionMenuView = Omit<SessionContextMenuProps, 'x' | 'y' | 'from' | 'session' | 'onDismiss' | 'canSwitchAccount' | 'switchItems'> & {
  provider: Session['provider']
  /** 2.1.3-beta.44: it opens the one Switch account list beside the card. */
  switchAccount?: { open: (keys: boolean) => void } | null
  /** 2.1.3-beta.44: a switch of this session waits for its work to end. `why`:
   *  what it waits for, where that is said. */
  switchWaiting?: { why: string | null; to?: string | null; ends?: boolean; now: () => void; cancel: () => void } | null
  /** The tab's Restart: its warning at the card, refused with `why`. */
  restart?: { why: string | null; run: () => void }
}

/**
 * 1 A session row's (2.1.3-beta.38 lane MENU38: the one menu part): Rename…,
 * its config's pin, the live watchdog checks (switches), Remove from group,
 * the account's sign-ins, Switch account (the one list, beside the card:
 * switch-account/SwitchMenu; while a switch waits, Switch now with what it
 * waits for and Cancel switch in its place), Restart (its warning at the card,
 * sidebar/RestartFromMenu), Close session.
 */
export function sessionMenu(v: SessionMenuView): MenuEntry[] {
  // WP2 PR 4, P4.6 (row 58): Claude's account items act on a Claude account's
  // claude.ai session and Claude Code sign-in. In a Codex session they acted on
  // ANOTHER account, the primary Claude profile (the #216 fallback; P3.6 V5),
  // so a Codex row never shows them, whatever the caller passes. Open artifacts
  // has no Codex replacement until the artifacts record (completion plan,
  // P4.6, a section 19 record the owner signs) decides one: Codex has no
  // artifacts equivalent on either supported version (P3.1 answer 11).
  const claudeWebItems = (v.provider ?? 'claude') === 'claude'
  const openArtifacts = claudeWebItems ? v.onOpenArtifacts : undefined
  const signInWeb = claudeWebItems ? v.onAuthenticateWeb : undefined
  // The sign-in typed into the tab, where its assistant's package has a command for it.
  const signInCommand = tryGetRendererProvider(v.provider ?? DEFAULT_PROVIDER_ID)?.sessionSignInCommand
  const signInCode = signInCommand ? v.onSignInCode : undefined
  // P4.6 (row 58): a Codex row's own web-session item, its account the one the
  // session runs under. Never on a Claude row, whatever the caller passes.
  const chatgptSignIn = v.provider === 'codex' ? v.onCodexWebSignIn : undefined
  const checks = v.watchdogChecks
  const toggle = v.onToggleWatchdogCheck

  const out: MenuEntry[] = [{ id: 'rename', label: asks(MENU_WORDS.rename), run: v.onRename, testId: 'session-ctx-rename' }]
  if (v.onPinConfig) out.push({ id: 'pin', label: pinMenuLabel(v.configPinned), run: v.onPinConfig, testId: 'session-ctx-pin' })
  if (checks && toggle) {
    // Three switches a user flips more than one of: the menu stays open.
    out.push(menuRule('watchdog'), menuLabel('watchdog-label', 'Watchdog auto-retry', undefined, 'session-ctx-watchdog'))
    for (const { key, label } of WATCHDOG_CHECK_ITEMS) {
      const unavailable = v.watchdogUnavailable?.includes(key) === true
      out.push({
        id: `watchdog-${key}`, label, check: checks[key], keepOpen: true, run: () => toggle(key), testId: `session-ctx-watchdog-${key}`,
        ...(unavailable ? { why: 'Not available', hover: WATCHDOG_UNAVAILABLE_HINT } : {}),
      })
    }
    if (v.hasGroup) out.push(menuRule('watchdog-end'))
  }
  if (v.hasGroup) out.push({ id: 'ungroup', label: MENU_WORDS.removeFromGroup, red: true, run: v.onRemoveFromGroup, testId: 'session-ctx-ungroup' })

  // #216: account actions, reachable from the session itself. If artifacts
  // will not open, the fix is the next item down rather than a trip to
  // Settings — which is the whole reason these live here.
  if (openArtifacts || signInWeb || signInCode) {
    out.push(menuRule('account'))
    if (openArtifacts) {
      out.push({
        id: 'artifacts', label: MENU_WORDS.openArtifacts, run: openArtifacts, testId: 'session-ctx-artifacts',
        why: v.hasWebSession ? null : 'Not signed in',
        hover: v.hasWebSession ? 'Open this account’s artifacts on claude.ai' : 'Sign in to claude.ai first',
      })
    }
    if (signInWeb) out.push({ id: 'web', label: asks(v.hasWebSession ? 'Sign in to claude.ai again' : 'Sign in to claude.ai'), run: signInWeb, testId: 'session-ctx-web' })
    if (signInCode) {
      const name = assistantName(v.provider ?? DEFAULT_PROVIDER_ID)
      out.push({
        id: 'code', label: `Sign in to ${name}`, run: signInCode, testId: 'session-ctx-code',
        why: v.codeNotChecked ? v.codeNotChecked.label : v.codeSignedIn ? 'Signed in' : null,
        hover: v.codeNotChecked ? v.codeNotChecked.reason : v.codeSignedIn ? `Already signed in to ${name} for this account` : `Runs ${signInCommand} in this session’s terminal`,
      })
    }
  }

  if (chatgptSignIn) {
    out.push(menuRule('chatgpt'), {
      id: 'chatgpt', label: asks(v.codexWebSignedIn ? 'Sign in to chatgpt.com again' : 'Sign in to chatgpt.com'), run: chatgptSignIn, testId: 'session-ctx-codex-web',
      why: v.codexWebUnavailable ? 'Needs newer app' : null,
      hover: v.codexWebUnavailable
        ? `chatgpt.com: ${v.codexWebUnavailable}`
        : v.codexWebSignedIn ? 'This account is signed in to chatgpt.com. To use a different chatgpt.com sign-in, sign out of chatgpt.com first (its line on the Accounts page)' : 'Sign this account in to chatgpt.com, in a sign-in window',
    })
  }

  if (v.switchWaiting) {
    // In Switch account's place, what it waits for and its two ways on: now,
    // red where that ends what it waits for, or not at all.
    const { why, to, ends = true, now, cancel } = v.switchWaiting
    out.push(
      menuRule('switch'),
      menuLabel('switch-wait', waitingLine(why), undefined, 'session-ctx-switch-why'),
      { id: 'switch-now', label: SWITCH_NOW, red: ends, run: now, testId: 'session-ctx-switch-now', ...(to ? { end: <span className="svc-to" title={to} data-testid="session-ctx-switch-to">{goesToWords(to)}</span> } : {}) },
      { id: 'switch', label: CANCEL_SWITCH, run: cancel, testId: 'session-ctx-switch' },
    )
  } else if (v.switchAccount) {
    const { open } = v.switchAccount
    out.push(menuRule('switch'), { id: 'switch', label: SWITCH_ACCOUNT, runKeyed: open, testId: 'session-ctx-switch' })
  }

  out.push(menuRule('close'))
  if (v.restart) out.push({ id: 'restart', label: asks(RESTART_WORDS.restart), run: v.restart.run, why: v.restart.why, testId: 'session-ctx-restart' })
  out.push({ id: 'close', label: MENU_WORDS.closeSession, red: true, run: v.onClose, testId: 'session-ctx-close' })
  return out
}

/** A session row's menu, on the one menu part. */
export default function SessionContextMenu({
  x, y, from, session, onDismiss, canSwitchAccount, switchItems, ...rest
}: SessionContextMenuProps) {
  const showSwitch = !!canSwitchAccount && !!switchItems?.length
  const held = useRestartHeld(session.id)
  const waitingTo = useSwitchChoiceStore((s) => s.waiting[session.id])
  const waits = waitingTo !== undefined
  const waitsFor = useSwitchWaitsFor(session.id)
  const ends = useSwitchNowEnds(session.id)
  // The account a waiting switch goes to, by name, or by address where two are named alike.
  const target = switchItems?.find((i) => i.value === waitingTo)
  const to = switchItems && target ? addressWhereNamedAlike(switchItems, target) || target.label : null
  const restartWhy = held ? MENU_WHY.busy : nothingRuns(session) ? RESTART_WORDS.nothingRunning : null
  return (
    <ItemMenu
      label="Session"
      items={sessionMenu({
        ...rest,
        provider: session.provider,
        switchWaiting: waits
          ? {
              why: waitsFor,
              to,
              ends,
              // A wait never asked about the conversation asks now, beside the card.
              now: () => void goWaitingSwitch(session.id).then(() => {
                if (useSwitchChoiceStore.getState().request?.sessionId === session.id) openSwitchMenu(session.id, 'card', from ?? null, false)
              }),
              cancel: () => cancelSwitchWait(session.id),
            }
          : null,
        restart: { why: restartWhy, run: () => openRestartWarning(session.id, 'card') },
        // Beside the card the menu opened on, which stays in sight.
        switchAccount: showSwitch ? { open: (keys) => openSwitchMenu(session.id, 'card', from ?? null, keys) } : null,
      })}
      at={{ x, y, from: from ?? document.body }}
      onClose={onDismiss}
      testId="session-ctx-menu"
    />
  )
}
