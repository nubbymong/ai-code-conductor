// src/renderer/components/AccountLaunchGate.tsx
// App-root modal that asks which account a session should launch under, the
// first time it spawns this app-run. Driven by accountGateStore: renders the
// head of the queue, resolves the awaiting spawn on Launch. Fail-open by
// design lives in TerminalView (this component is only shown when a gate was
// genuinely requested). Mouse + keyboard; Enter launches with the selection.
//
// 2.1.3-beta.42 (lane ASKS41, #820): a RESUMED session's dialog has two
// buttons that do two things, Not now and Launch. Launch starts the session
// on the account shown. Not now, and Escape, start NOTHING: the tab stays,
// not started, with its conversation, its saved account and its place, and
// asks again when it is started (the store's notNow, TerminalView's branch).
// "Keep this session's account" is gone: it started the session on the
// account Launch starts it on, so two buttons did one thing. A new session's
// dialog is as it was: Cancel closes the new tab.
//
// 2.1.3-beta.38 (lane PICKA38): the accounts are the approved Switch account
// v3 rows (9 Dec 2026), on the one menu part, in place of a native dropdown:
// the account control draws the selected account's row, and opens the
// Account menu of every account a start may pick, Not in use then In use,
// each with its weekly share and its hours to reset
// (switch-account/startRows.tsx). One dialog for a session start, a resume
// and an Ask Conductor start: TerminalView asks it for all three.
import React, { useState, useId } from 'react'
import { useAccountGateStore, type PendingAccountGate } from '../stores/accountGateStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { chipColourKeyForProfile } from '../utils/accountChip'
import { resolveAccountName } from '../../shared/account-chip-color'
import { isAccountActive, type AccountProfile } from '../../shared/account-types'
import { resumedSessionOwnAccount } from '../utils/sessionLaunch'
import { useSwitchList } from './switch-account/useSwitchList'
import { useRowColour } from './switch-account/SwitchRows'
import { startGroups, startMenu, StartRowParts } from './switch-account/startRows'
import { ItemMenu } from './ui/ItemMenu'
import {
  DialogOverlay,
  DialogPanel,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogButton,
  DIALOG_INPUT_CLASS,
  DIALOG_INPUT_STYLE,
} from './ui/Dialog'

/** The label over the account control, and its menu's name. */
const ACCOUNT = 'Account'
/** Not now's hover on a resume: what it does and when it asks again. */
const NOT_NOW_HOVER = 'Keep the tab without starting it. It asks again when you start it.'
/** A resume whose account cannot be used: its state, in place of a row. */
const OWN_STATE = { gone: 'Account removed', inactive: 'Account inactive', none: 'No saved account' } as const

/**
 * `suppressed` — a boot gate owns the screen right now, so this modal must not
 * paint on top of it. The QUEUE IS UNTOUCHED while suppressed: the awaiting
 * spawn keeps waiting on its promise (there is no timeout anywhere in this
 * path), so the picker surfaces unanswered the moment the gate chain clears.
 *
 * This overlay was the third boot-time surface still outside pickBootGate, and
 * it failed the same way the other two did: a restore spawns its sessions as
 * soon as the Resume sessions window is answered, while a page later in the chain is
 * still on screen -- so the per-session account picker painted over a page the
 * user had not finished with. See utils/bootGates.ts.
 */
export default function AccountLaunchGate({ suppressed = false }: { suppressed?: boolean }) {
  const pending = useAccountGateStore((s) => s.queue[0] ?? null)
  const resolveChoice = useAccountGateStore((s) => s.resolveChoice)
  const cancelChoice = useAccountGateStore((s) => s.cancelChoice)
  const notNow = useAccountGateStore((s) => s.notNow)
  // #446: a RESTORED session (the 'ask' resume path) is never discarded the
  // way a brand-new launch's tab is: its two answers are Not now (the tab
  // stays, nothing starts) and Launch, and it has no Cancel.
  const isRestore = useAccountGateStore((s) => s.restored.includes(pending?.sessionId ?? ''))
  const profiles = useAccountProfilesStore((s) => s.profiles)
  // Only active accounts are selectable at launch: an inactive account has been
  // parked and must not be chosen for a session, a restored one included: main
  // refuses a session on a switched-off account (inactiveAccountRefusal), so
  // offering the session's own parked account would be a dead choice. The
  // primary is always active, so it is always a valid fallback.
  const isSelectable = (p: (typeof profiles)[number]) => isAccountActive(p)
  // If nothing is selectable (a no-primary install where every remaining account
  // was parked, e.g. after deleting the last active one) fall back to all
  // profiles rather than a dead, empty picker -- a choice beats no choice.
  // A tab on a machine lists only the accounts it may start on there.
  const listed = pending?.only ? profiles.filter((p) => pending.only!.includes(p.id)) : profiles
  const activeSelectable = listed.filter(isSelectable)
  const selectableProfiles = activeSelectable.length > 0 ? activeSelectable : listed
  // Pre-select: the session's pinned profile, else primary, else the first
  // selectable (never an inactive account). The pinned id is honoured only if
  // it still EXISTS (#446): the 'ask' resume path routes an already-pinned
  // profileId through this gate, and a session pinned to a since-DELETED account
  // would otherwise pre-select an id with no row in the list — a blank
  // control. A missing pin falls through to primary/first, same as no pin, and
  // so does a pin to an account that is switched off (it is not in the list).
  const pinnedStillExists = !!pending?.currentProfileId && selectableProfiles.some((p) => p.id === pending.currentProfileId)
  const defaultSelectedId = () =>
    (pinnedStillExists ? pending!.currentProfileId : undefined) ?? selectableProfiles.find((p) => p.isPrimary)?.id ?? selectableProfiles[0]?.id ?? ''
  // What the user picked belongs to ONE question (#977): this component stays
  // mounted and answers one tab after another, so the pick is kept with the
  // question it was made in (the store adds a new one for each tab that asks,
  // and never rewrites it). So a tab's dialog shows its own account from its
  // first drawing, never the one of the tab before it. A picked account that
  // is made inactive or removed meanwhile is no pick any more.
  const [picked, setPicked] = useState<{ question: PendingAccountGate; id: string } | null>(null)
  const pickStands = pending !== null && picked?.question === pending && selectableProfiles.some((p) => p.id === picked.id)
  const selected = pickStands ? picked.id : defaultSelectedId()

  // After every hook, so suppression never changes the hook order.
  if (!pending || suppressed) return null

  const launch = () => resolveChoice(selected || undefined)

  // Keyed by the tab: the Switch account list is read once each time a
  // tab's dialog shows, as the list is once per opening.
  return (
    <StartSession
      key={pending.sessionId}
      pending={pending}
      isRestore={isRestore}
      selectable={selectableProfiles}
      selected={selected}
      onSelect={(id) => setPicked({ question: pending, id })}
      onLaunch={launch}
      onCancel={cancelChoice}
      onNotNow={notNow}
    />
  )
}

/** The dialog for the tab at the head of the queue. */
function StartSession({ pending, isRestore, selectable, selected, onSelect, onLaunch, onCancel, onNotNow }: {
  pending: PendingAccountGate
  isRestore: boolean
  /** The accounts a start may pick (AccountLaunchGate's selectableProfiles). */
  selectable: readonly AccountProfile[]
  selected: string
  onSelect: (id: string) => void
  onLaunch: () => void
  /** A new session's Cancel: its tab closes. */
  onCancel: () => void
  /** A resumed session's Not now: nothing starts, the tab stays. */
  onNotNow: () => void
}) {
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountColourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const accountsSnapshot = useProviderAccountsStore((s) => s.snapshot)
  const lastUsedAccountId = useSettingsStore((s) => s.settings.lastUsedAccountId)
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === pending.sessionId) ?? null)
  // The Switch account list of the tab being started: its quiet reads (the
  // sign-ins here, the last known usage), never a reading of its own. The
  // tab runs on no account yet, so it puts none In use.
  const list = useSwitchList(session, undefined, true)
  const colourOf = useRowColour()
  const labelId = useId()
  const controlId = useId()
  // The account control the Account menu opens from, while it is open.
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)

  // Every account a start may pick, as Switch account draws it; where the
  // list has no row for one, by the name its own list gives it, its dot in
  // the colour the stores hold (P3.6, row 7: the identity's, else the
  // override, as a chip's).
  const groups = startGroups(selectable.map((p) => ({
    id: p.id,
    label: resolveAccountName(p.accountEmail, p.name, accountAliases),
    colourKey: chipColourKeyForProfile(p, { snapshot: accountsSnapshot, overrides: accountColourOverrides }),
  })), (pending.only ? list?.rows.map((r) => (r.action === 'sign-in' || r.action === 'signing-in' ? { ...r, action: 'switch' as const } : r)) : list?.rows) ?? null)
  const rowOf = (id: string | undefined) => (id ? groups.flatMap((g) => g.rows).find((r) => r.id === id) : undefined)

  // The shortcut row, shown while its account is not the selection, so its
  // account can be (re)chosen in one click. Only shown when it resolves to a
  // real, SELECTABLE profile: a parked account must not be launchable, and
  // this one-click shortcut bypasses the list, so it has to apply the same
  // isAccountActive gate the list does (adversarial review: otherwise Use
  // launches a parked account). While its account is the selection, the
  // account control carries its mark instead.
  //
  // O9: what the row names depends on the launch.
  //   - A NEW session: "Most recent", the account most recently chosen for any
  //     session (the global lastUsedAccountId). Skipped on a first-ever launch
  //     or if that account was since deleted or parked.
  //   - A RESUMED session: "This session's account", the account THAT session
  //     last ran on (utils/sessionLaunch resumedSessionOwnAccount), never the
  //     global one. A multi-session resume answers one picker per session in
  //     turn, so the global value names the session answered just before. A pin
  //     to a removed or a switched-off account shows no row, only its state,
  //     and the selection falls back as above (main refuses a session on either).
  const own = isRestore ? resumedSessionOwnAccount(pending.currentProfileId, profiles) : undefined
  const ownProfile = own?.id ? profiles.find((p) => p.id === own.id && isAccountActive(p)) : undefined
  const ownIsSwitchedOff = !!own?.id && profiles.some((p) => p.id === own.id && !isAccountActive(p))
  const ownState = isRestore && !ownProfile
    ? (own?.gone ? OWN_STATE.gone : ownIsSwitchedOff ? OWN_STATE.inactive : OWN_STATE.none)
    : ''
  const lastUsedProfile = lastUsedAccountId
    ? profiles.find((p) => p.id === lastUsedAccountId && isAccountActive(p))
    : undefined
  const shortcutRow = rowOf((isRestore ? ownProfile : lastUsedProfile)?.id)
  const mark = isRestore ? "This session's account" : 'Most recent'
  const selectedRow = rowOf(selected)

  const onControlKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      // A key held down on the last dialog's button answers that session, and
      // this dialog opens with the focus here: its repeats answer nothing, so
      // one press starts one session (as the Escape of onDialogKey).
      if (!e.repeat) onLaunch()
    } else if (e.key === 'Escape' && !isRestore) {
      // A new session: Cancel, as it was. A resume's Escape is the dialog's
      // own (onDialogKey), wherever the focus is inside it.
      e.preventDefault()
      onCancel()
    } else if (e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault()
      setMenuAt(e.currentTarget)
    }
  }

  // A resume's Escape is Not now, from any control in the dialog. Not while the
  // account menu is open (its Escape closes it), and not a key held down: one
  // press answers this session, never the ones waiting behind it.
  const onDialogKey = (e: React.KeyboardEvent) => {
    if (!isRestore || e.key !== 'Escape' || menuAt !== null) return
    e.preventDefault()
    e.stopPropagation()
    if (e.repeat) return
    onNotNow()
  }

  return (
    <DialogOverlay z="z-[60]" dim={0.5} onKeyDown={onDialogKey}>
      <DialogPanel width="w-[420px]" ariaLabel="Choose account for this session" testId="account-launch-gate">
        <DialogHeader
          title={isRestore ? 'Resume session' : 'Start session'}
          subtitle={pending.sessionLabel
            ? <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{pending.sessionLabel}</span>
            : undefined}
        />

        <DialogBody>
          {shortcutRow && selected !== shortcutRow.id && (
            <div
              className="flex items-center gap-2 mb-4 rounded-md px-3 py-2"
              style={{
                background: 'color-mix(in srgb, var(--surface-base) 60%, transparent)',
                border: '1px solid var(--border-subtle)',
              }}
              data-testid="account-launch-lastused"
              data-kind={isRestore ? 'own' : 'recent'}
            >
              <StartRowParts row={shortcutRow} colour={colourOf(shortcutRow)} mark={mark} testId="account-launch-lastused" />
              <button
                type="button"
                onClick={() => onSelect(shortcutRow.id)}
                data-testid="account-launch-lastused-use"
                className="text-xs text-[var(--brand)] hover:underline shrink-0 focus-ring rounded"
              >
                Use
              </button>
            </div>
          )}
          {ownState && (
            <p className="text-xs mb-4" style={{ color: 'var(--text-secondary)' }} data-testid="account-launch-own-notice">
              {ownState}
            </p>
          )}

          <label id={labelId} className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>{ACCOUNT}</label>
          <button
            id={controlId}
            type="button"
            autoFocus
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            aria-labelledby={`${labelId} ${controlId}`}
            onClick={(e) => setMenuAt(e.currentTarget)}
            onKeyDown={onControlKey}
            data-testid="account-launch-select"
            data-account={selected}
            className={`${DIALOG_INPUT_CLASS} flex items-center gap-2 text-left`}
            style={DIALOG_INPUT_STYLE}
          >
            {selectedRow && <StartRowParts row={selectedRow} colour={colourOf(selectedRow)} mark={selected === shortcutRow?.id ? mark : undefined} testId="account-launch-select" />}
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 ml-auto" style={{ color: 'var(--text-muted)' }}>
              <path d="M2 3.5L5 6.5L8 3.5" />
            </svg>
          </button>
          {menuAt && (
            <ItemMenu
              label={ACCOUNT}
              items={startMenu(groups, selected, { pick: onSelect, colourOf })}
              at={menuAt}
              onClose={() => setMenuAt(null)}
              testId="account-launch-menu"
            />
          )}
        </DialogBody>

        <DialogFooter>
          {isRestore ? (
            <DialogButton variant="secondary" onClick={onNotNow} testId="account-launch-not-now" title={NOT_NOW_HOVER}>
              Not now
            </DialogButton>
          ) : (
            <DialogButton variant="secondary" onClick={onCancel} testId="account-launch-cancel" title="Don't launch; close this session tab">
              Cancel
            </DialogButton>
          )}
          <DialogButton
            variant="primary"
            onClick={onLaunch}
            testId="account-launch-confirm"
          >
            Launch
          </DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
