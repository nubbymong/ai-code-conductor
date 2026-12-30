// The Accounts page as the app shows it: its data and actions bound to the app
// (useAccountsPageData, useAccountsPageActions). Signing in happens in the
// page's right bar; the window kept here is the one the Switch account list
// opens over a session.
import React, { useMemo } from 'react'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { providerView, useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { SignInWindow } from './sign-in/SignInWindow'
import { AccountsPage } from './AccountsPage'
import { useAccountsPageData } from './useAccountsPageData'
import { useAccountsPageActions, type AccountsNavigation } from './useAccountsPageActions'

export interface AccountsRouteProps {
  /** Close the page (back to the sessions). */
  onClose: () => void
  /** Show the sessions view: a sign-in tab was opened there. */
  onNavigateToSessions: () => void
  onOpenTokenomics: () => void
  /** Show a machine on the Machines page (null: This computer): the
   *  account's Machines row names each machine with Open. Absent, the names
   *  are plain text (#540: never an Open that does nothing). */
  onOpenMachine?: (did: string | null) => void
}

/** What the window is opened for. */
export type AccountsDialog = { kind: 'sign-in-again'; accountId: string }

/** The window the Switch account list opens "Sign in again" in (where "A
 *  different account" adds one in the same window). */
export function AccountsDialogs({ dialog, closeDialog, onOtherAccount }: {
  dialog: AccountsDialog | null
  /** Closes the dialog named, or any dialog with none named. `signedIn`:
   *  "Sign in again" ended signed in as its account. */
  closeDialog: (which?: AccountsDialog, signedIn?: boolean) => void
  /** "Sign in again" turned to another account, and stays open for it. */
  onOtherAccount?: (which: AccountsDialog) => void
}) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  if (dialog?.kind === 'sign-in-again') {
    const account = snapshot?.accounts.find((a) => a.id === dialog.accountId)
    if (!account || !providerView(snapshot, account.providerId)) return null
    return (
      <SignInWindow
        key={`again:${account.id}`}
        providerId={account.providerId}
        open={{ kind: 'again', accountId: account.id }}
        onClose={(signedIn) => closeDialog(dialog, signedIn)}
        onOtherAccount={() => onOtherAccount?.(dialog)}
      />
    )
  }
  return null
}

export function AccountsRoute({ onClose, onNavigateToSessions, onOpenTokenomics, onOpenMachine }: AccountsRouteProps) {
  const theme = useResolvedTheme()
  const source = useAccountsPageData()
  const nav = useMemo<AccountsNavigation>(
    () => ({ toSessions: onNavigateToSessions, toTokenomics: onOpenTokenomics, ...(onOpenMachine ? { toMachine: onOpenMachine } : {}) }),
    [onNavigateToSessions, onOpenTokenomics, onOpenMachine],
  )
  const { actions } = useAccountsPageActions(source, nav)
  return <AccountsPage data={source.data} actions={actions} onClose={onClose} theme={theme} />
}
