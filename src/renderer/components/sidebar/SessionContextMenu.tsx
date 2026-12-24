import React from 'react'
import { Session } from '../../stores/sessionStore'
import { ItemMenu, menuBlock, menuLabel, menuRule, type MenuEntry, type MenuItem } from '../ui/ItemMenu'
import { asks, MENU_WHY, MENU_WORDS } from '../ui/menuWords'
import { nothingRuns, openRestartWarning, useRestartHeld } from '../../hooks/useRestartInput'
import { RESTART_WORDS } from '../../lib/restartControl'
import type { SwitchAccountItem } from '../../utils/switchAccountItems'
import { useSwitchList } from '../switch-account/useSwitchList'
import { switchGroups, type SwitchGroupId, type SwitchRow } from '../switch-account/model'
import { GroupHead, ResetHours, RowDot, RowName, rowTickColour, SharePill, useRowColour } from '../switch-account/SwitchRows'
import { useSwitchDialogStore } from '../switch-account/SwitchAccountDialog'
import { cancelSwitchWait, useSwitchChoiceStore } from '../../hooks/useSwitchAccount'
import { CANCEL, OTHER_ACCOUNTS, SWITCH_ACCOUNT, SWITCH_WAITING } from '../accounts/words'
import { pinMenuLabel, WATCHDOG_CHECK_ITEMS, WATCHDOG_UNAVAILABLE_HINT } from './sessionsPanelState'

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

/** Switch account's accounts, as the list of the approved v3 reads them:
 *  each group's rows, each with its account's colour. */
export interface SessionMenuSwitch {
  groups: ReadonlyArray<{ id: SwitchGroupId; rows: ReadonlyArray<{ row: SwitchRow; colour: string }> }>
  onSwitch: (accountId: string) => void
  onOtherAccounts: () => void
}

/** What the session menu is built from: the props, the session's harness,
 *  and Switch account's accounts while it is offered. */
export type SessionMenuView = Omit<SessionContextMenuProps, 'x' | 'y' | 'from' | 'session' | 'onDismiss' | 'canSwitchAccount' | 'switchItems' | 'onSwitchAccount'> & {
  provider: Session['provider']
  switchAccount?: SessionMenuSwitch | null
  /** 2.1.3-beta.44: a switch of this session waits for its work to end. */
  switchWaiting?: { cancel: () => void } | null
  /** The tab's Restart: its warning at the card, refused with `why`. */
  restart?: { why: string | null; run: () => void }
}

/** An account of Switch account's layer: its tick (the one the tab runs on,
 *  in the account's colour), its dot, name, weekly share and hours to reset.
 *  A press on another switches to it; the tab's own has nothing to run, so
 *  the part draws it inert (no hover, a press does nothing, the menu stays). */
const accountItem = ({ row, colour }: { row: SwitchRow; colour: string }, onSwitch: (id: string) => void): MenuItem => ({
  id: `account-${row.key}`,
  label: row.name,
  tick: row.current,
  tickColour: rowTickColour(colour),
  content: (
    <>
      <RowDot colour={colour} />
      <RowName row={row} />
      <SharePill row={row} testId={`session-ctx-switch-row-${row.id}-week`} />
      <ResetHours row={row} testId={`session-ctx-switch-row-${row.id}-reset`} />
    </>
  ),
  ...(row.current ? {} : { run: () => onSwitch(row.id) }),
  testId: `session-ctx-switch-row-${row.id}`,
})

/**
 * 1 A session row's (2.1.3-beta.38 lane MENU38: the one menu part): Rename…,
 * its config's pin, the live watchdog checks (switches), Remove from group,
 * the account's sign-ins, Switch account (its accounts in a layer to the
 * side: the owner's note of 14 Dec 2026, "simple, layered"), Restart (its
 * warning at the card, sidebar/RestartFromMenu), Close session.
 */
export function sessionMenu(v: SessionMenuView): MenuEntry[] {
  // WP2 PR 4, P4.6 (row 58): Claude's account items act on a Claude account's
  // claude.ai session and Claude Code sign-in. In a Codex session they acted on
  // ANOTHER account, the primary Claude profile (the #216 fallback; P3.6 V5),
  // so a Codex row never shows them, whatever the caller passes. Open artifacts
  // has no Codex replacement until the artifacts record (completion plan,
  // P4.6, a section 19 record the owner signs) decides one: Codex has no
  // artifacts equivalent on either supported version (P3.1 answer 11).
  const claudeAccountItems = (v.provider ?? 'claude') === 'claude'
  const openArtifacts = claudeAccountItems ? v.onOpenArtifacts : undefined
  const signInWeb = claudeAccountItems ? v.onAuthenticateWeb : undefined
  const signInCode = claudeAccountItems ? v.onSignInCode : undefined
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
      out.push({
        id: 'code', label: 'Sign in to Claude Code', run: signInCode, testId: 'session-ctx-code',
        why: v.codeNotChecked ? v.codeNotChecked.label : v.codeSignedIn ? 'Signed in' : null,
        hover: v.codeNotChecked ? v.codeNotChecked.reason : v.codeSignedIn ? 'Already signed in to Claude Code for this account' : 'Runs /login in this session’s terminal',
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

  const sw = v.switchAccount
  if (v.switchWaiting) {
    // 2.1.3-beta.44: in Switch account's place, with its one way out.
    out.push(menuRule('switch'), { id: 'switch', label: SWITCH_WAITING, sub: [{ id: 'switch-cancel', label: CANCEL, run: v.switchWaiting.cancel, testId: 'session-ctx-switch-cancel' }], testId: 'session-ctx-switch' })
  } else if (sw) {
    // 2.1.3-beta.33 (#550, the approved mockup v3): the accounts signed in on
    // the tab's machine, Not in use then In use, the least used first, each
    // with its share and the hours to its reset; then "Other accounts..."
    // opens the dialog with every account.
    const sub: MenuEntry[] = []
    sw.groups.forEach((g, gi) => {
      if (gi > 0) sub.push(menuRule(`group-${g.id}-rule`))
      // A block, not the part's label: v3's group head (switch-account/
      // SwitchRows GroupHead, the Switch account dialog's too) is approved
      // content carried over as drawn, past the tick gutter in its own type.
      sub.push(menuBlock(`group-${g.id}`, () => <GroupHead id={g.id} inset="pl-[31px] pr-[9px]" testId={`session-ctx-switch-group-${g.id}-head`} />))
      for (const r of g.rows) sub.push(accountItem(r, sw.onSwitch))
    })
    if (sw.groups.length > 0) sub.push(menuRule('other-rule'))
    sub.push({ id: 'other', label: OTHER_ACCOUNTS, run: sw.onOtherAccounts, testId: 'session-ctx-switch-other' })
    out.push(menuRule('switch'), { id: 'switch', label: SWITCH_ACCOUNT, sub, testId: 'session-ctx-switch' })
  }

  out.push(menuRule('close'))
  if (v.restart) out.push({ id: 'restart', label: asks(RESTART_WORDS.restart), run: v.restart.run, why: v.restart.why, testId: 'session-ctx-restart' })
  out.push({ id: 'close', label: MENU_WORDS.closeSession, red: true, run: v.onClose, testId: 'session-ctx-close' })
  return out
}

/** A session row's menu, on the one menu part. Switch account's accounts
 *  are read (switch-account/useSwitchList) only while the menu is open and
 *  the item is offered. */
export default function SessionContextMenu({
  x, y, from, session, onDismiss, canSwitchAccount, switchItems, onSwitchAccount, ...rest
}: SessionContextMenuProps) {
  const showSwitch = !!canSwitchAccount && !!switchItems && switchItems.length > 1 && !!onSwitchAccount
  const switchList = useSwitchList(showSwitch ? session : null)
  const colourOf = useRowColour()
  const groups = switchList ? switchGroups(switchList.rows, true).map((g) => ({ id: g.id, rows: g.rows.map((row) => ({ row, colour: colourOf(row) })) })) : []
  const held = useRestartHeld(session.id)
  const waits = useSwitchChoiceStore((s) => !!s.waiting[session.id])
  const restartWhy = held ? MENU_WHY.busy : nothingRuns(session) ? RESTART_WORDS.nothingRunning : null
  return (
    <ItemMenu
      label="Session"
      items={sessionMenu({
        ...rest,
        provider: session.provider,
        switchWaiting: waits ? { cancel: () => cancelSwitchWait(session.id) } : null,
        restart: { why: restartWhy, run: () => openRestartWarning(session.id, 'card') },
        switchAccount: showSwitch && onSwitchAccount
          ? { groups, onSwitch: (id) => onSwitchAccount(id), onOtherAccounts: () => useSwitchDialogStore.getState().open(session.id) }
          : null,
      })}
      at={{ x, y, from: from ?? document.body }}
      onClose={onDismiss}
      testId="session-ctx-menu"
    />
  )
}
