// The Accounts page as the app shows it: its
// data and actions bound to the app (useAccountsPageData,
// useAccountsPageActions), and the two dialogs a registry account's actions
// open, as Settings, Accounts opens them.
import React, { useMemo } from 'react'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { accountDisplayName, accountNameInSentence, providerView, useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { AddProviderAccountDialog, SignInAgainDialog } from '../settings/accounts/AddProviderAccountDialog'
import { AccountsPage } from './AccountsPage'
import { useAccountsPageData } from './useAccountsPageData'
import { useAccountsPageActions, type AccountsDialog, type AccountsNavigation } from './useAccountsPageActions'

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

/** The two dialogs a registry account's actions open (Add account, Sign
 *  in again), as Settings, Accounts opened them: "A different account" in
 *  Sign in again hands over to Add account. */
export function AccountsDialogs({ dialog, closeDialog, openDialog }: {
  dialog: AccountsDialog | null
  /** Closes the dialog named, or any dialog with none named. `signedIn`:
   *  "Sign in again" ended signed in as its account. */
  closeDialog: (which?: AccountsDialog, signedIn?: boolean) => void
  openDialog: (d: AccountsDialog) => void
}) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  if (dialog?.kind === 'add') {
    const provider = providerView(snapshot, dialog.providerId)
    if (!provider) return null
    return (
      <AddProviderAccountDialog
        provider={provider}
        {...(dialog.resume ? { resume: dialog.resume } : {})}
        {...(dialog.initialMethod ? { initialMethod: dialog.initialMethod } : {})}
        onClose={() => closeDialog(dialog)}
      />
    )
  }
  if (dialog?.kind === 'sign-in-again') {
    const account = snapshot?.accounts.find((a) => a.id === dialog.accountId)
    const provider = account ? providerView(snapshot, account.providerId) : undefined
    if (!account || !provider || !snapshot) return null
    return (
      <SignInAgainDialog
        provider={provider}
        account={account}
        name={accountDisplayName(snapshot, account)}
        nameInSentence={accountNameInSentence(snapshot, account)}
        onClose={(signedIn) => closeDialog(dialog, signedIn)}
        onNewAccount={(initialMethod) => openDialog({ kind: 'add', providerId: account.providerId, initialMethod })}
        onSeparate={(resume) => openDialog({ kind: 'add', providerId: account.providerId, resume })}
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
  const { actions, dialog, closeDialog, openDialog } = useAccountsPageActions(source, nav)
  return (
    <>
      <AccountsPage data={source.data} actions={actions} onClose={onClose} theme={theme} />
      <AccountsDialogs dialog={dialog} closeDialog={closeDialog} openDialog={openDialog} />
    </>
  )
}
