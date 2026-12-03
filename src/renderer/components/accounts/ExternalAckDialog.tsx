// The yes the user gives before the Accounts page signs out of, or archives,
// a provider's own sign-in on this computer (nubbymong/aicc_planning#499,
// moved from Settings, Accounts with its words unchanged). That sign-in is
// shared with other apps on this computer, the provider's own CLI among
// them, so signing out here signs them out too; archiving it is final (O5):
// the app no longer uses that sign-in, so its archived account has no
// Restore and main refuses one.
import React from 'react'
import type { AccountsSnapshot, ProviderInstallationView } from '../../../shared/providers'
import { externalHomeFolder, externalHomeLabelInSentence } from '../../stores/providerAccountsStore'
import { DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape } from '../ui/Dialog'
import { AccountsModal } from '../settings/accounts/accounts-ui'

export type ExternalAck = 'logout' | 'archive'

export function ExternalAckDialog({ kind, provider, snapshot, onConfirm, onCancel }: {
  kind: ExternalAck
  provider: Pick<ProviderInstallationView, 'providerId' | 'displayName'>
  snapshot: AccountsSnapshot | null
  onConfirm: () => void
  onCancel: () => void
}) {
  // onBody: AccountsModal portals this dialog onto document.body, so it stays
  // on screen (and keeps hearing Escape) when the page's tab is hidden.
  useDialogEscape(onCancel, true, undefined, { onBody: true })
  const home = externalHomeLabelInSentence(provider, externalHomeFolder(snapshot, provider.providerId))
  const title = kind === 'logout' ? `Sign out of ${home}?` : `Archive ${home}?`
  return (
    <AccountsModal labelledBy="external-ack-title" role="alertdialog" testId="external-ack-dialog" overlayTestId="external-ack-overlay">
      <DialogHeader title={title} titleId="external-ack-title" onClose={onCancel} />
      <DialogBody>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }} data-testid="external-ack-text">
          {kind === 'logout'
            ? `This sign-in is shared with other apps on this computer, including the ${provider.displayName} CLI itself. Signing out here signs them out too.`
            : `Archiving is final: this account cannot be restored, because this app no longer uses the ${provider.displayName} sign-in already on this computer. Archiving only forgets that sign-in in this app: it is shared with other apps on this computer, including the ${provider.displayName} CLI, and it stays signed in for them.`}
        </p>
      </DialogBody>
      <DialogFooter>
        <DialogButton variant="ghost" onClick={onCancel} testId="external-ack-cancel" data-autofocus="">Cancel</DialogButton>
        <DialogButton variant={kind === 'archive' ? 'primary' : 'danger'} onClick={onConfirm} testId="external-ack-confirm">
          {kind === 'logout' ? 'Sign out' : 'Archive'}
        </DialogButton>
      </DialogFooter>
    </AccountsModal>
  )
}
