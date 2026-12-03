// The Accounts page as the app shows it (nubbymong/aicc_planning#499): its
// data and actions bound to the app (useAccountsPageData,
// useAccountsPageActions), and the two dialogs a registry account's actions
// open, as Settings, Accounts opens them.
import React, { useMemo } from 'react'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { accountDisplayName, accountNameInSentence, providerView, useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { AddProviderAccountDialog, SignInAgainDialog } from '../settings/accounts/AddProviderAccountDialog'
import { AccountsPage } from './AccountsPage'
import { useAccountsPageData } from './useAccountsPageData'
import { useAccountsPageActions, type AccountsNavigation } from './useAccountsPageActions'

export interface AccountsRouteProps {
  /** Close the page (back to the sessions). */
  onClose: () => void
  /** Show the sessions view: a sign-in tab was opened there. */
  onNavigateToSessions: () => void
  onOpenTokenomics: () => void
}

export function AccountsRoute({ onClose, onNavigateToSessions, onOpenTokenomics }: AccountsRouteProps) {
  const theme = useResolvedTheme()
  const source = useAccountsPageData()
  const nav = useMemo<AccountsNavigation>(() => ({ toSessions: onNavigateToSessions, toTokenomics: onOpenTokenomics }), [onNavigateToSessions, onOpenTokenomics])
  const { actions, dialog, closeDialog, openDialog } = useAccountsPageActions(source, nav)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)

  let overlay: React.ReactNode = null
  if (dialog?.kind === 'add') {
    const provider = providerView(snapshot, dialog.providerId)
    if (provider) {
      overlay = (
        <AddProviderAccountDialog
          provider={provider}
          {...(dialog.resume ? { resume: dialog.resume } : {})}
          {...(dialog.initialMethod ? { initialMethod: dialog.initialMethod } : {})}
          onClose={closeDialog}
        />
      )
    }
  } else if (dialog?.kind === 'sign-in-again') {
    const account = snapshot?.accounts.find((a) => a.id === dialog.accountId)
    const provider = account ? providerView(snapshot, account.providerId) : undefined
    if (account && provider && snapshot) {
      overlay = (
        <SignInAgainDialog
          provider={provider}
          account={account}
          name={accountDisplayName(snapshot, account)}
          nameInSentence={accountNameInSentence(snapshot, account)}
          onClose={closeDialog}
          onNewAccount={(initialMethod) => openDialog({ kind: 'add', providerId: account.providerId, initialMethod })}
          onSeparate={(resume) => openDialog({ kind: 'add', providerId: account.providerId, resume })}
        />
      )
    }
  }

  return (
    <>
      <AccountsPage data={source.data} actions={actions} onClose={onClose} theme={theme} />
      {overlay}
    </>
  )
}
