// The yes the user gives before the Accounts page signs out of, or archives,
// a provider's own sign-in on this computer
// (moved from Settings, Accounts; 2.1.3-beta.32 review F3: one line, its
// whole reason the hover). That sign-in is
// shared with other apps on this computer, the provider's own CLI among
// them, so signing out here signs them out too; archiving it is final (O5):
// the app no longer uses that sign-in, so its archived account has no
// Restore and main refuses one.
import React from 'react'
import type { AccountsSnapshot, ProviderInstallationView } from '../../../shared/providers'
import { externalHomeFolder, externalHomeLabelInSentence } from '../../stores/providerAccountsStore'
import { DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape } from '../ui/Dialog'
import { AccountsModal } from '../settings/accounts/accounts-ui'
import { ACK_ARCHIVE_LINE, ACK_SIGN_OUT_LINE, ackArchiveTitle, ackSignOutTitle } from './words'

export type ExternalAck = 'logout' | 'archive'

export function ExternalAckDialog({ kind, provider, snapshot, onConfirm, onCancel }: {
  kind: ExternalAck
  provider: Pick<ProviderInstallationView, 'providerId' | 'displayName'>
  snapshot: AccountsSnapshot | null
  onConfirm: () => void
  onCancel: () => void
}) {
  // onBody: AccountsModal portals this dialog onto document.body, outside the
  // page's box, and this hook runs outside that portal. The dialog goes with its
  // page when the tab is hidden (the page's effects, this Escape too, are let
  // go) and is back with it.
  useDialogEscape(onCancel, true, undefined, { onBody: true })
  const home = externalHomeLabelInSentence(provider, externalHomeFolder(snapshot, provider.providerId))
  const title = kind === 'logout' ? `Sign out of ${home}?` : `Archive ${home}?`
  return (
    <AccountsModal labelledBy="external-ack-title" role="alertdialog" testId="external-ack-dialog" overlayTestId="external-ack-overlay">
      <DialogHeader title={title} titleId="external-ack-title" onClose={onCancel} />
      <DialogBody>
        {/* One line; the whole reason is its hover. */}
        <p
          className="text-[12.5px] leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
          title={kind === 'logout' ? ackSignOutTitle(provider.displayName) : ackArchiveTitle(provider.displayName)}
          data-testid="external-ack-text"
        >
          {kind === 'logout' ? ACK_SIGN_OUT_LINE : ACK_ARCHIVE_LINE}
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
