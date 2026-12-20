// What Settings, Accounts still manages for a provider whose accounts this
// app manages itself: its archived accounts,
// with Restore, and the setups an interruption left behind, with Resume and
// Discard. Every live account is on the Accounts page now, one line each,
// with everything its row here used to offer; that page's foot links here
// when there is something to manage. The account 2.1.1-beta.2 registered for
// this computer's own sign-in has no Restore once archived (O5): its row
// says why instead. While the provider is off, both lists are shown but not
// managed.
import React, { useState } from 'react'
import type { AccountView, AccountsSnapshot, PendingSetupView, ProviderId, ProviderInstallationView } from '../../../../shared/providers'
import {
  useProviderAccountsStore, providerAccountActions, providerView, accountDisplayName, accountFailureText, signInMethodLabel,
  externalSignInRetired, selectArchivedAccounts, canOfferRestore,
} from '../../../stores/providerAccountsStore'
import { ProviderMark } from '../../sidebar/Badges'
import { Section } from '../../SettingsPage'
import { MutedLine, ErrorLine, RowButton, noBreakHyphens } from './accounts-ui'
import { AddProviderAccountDialog } from './AddProviderAccountDialog'
import { WaitEdge, WAIT_LATE_USER_MS } from '../../ui/Waiting'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "12 Sep": the day it was archived, in local time. */
export function archivedOn(at: number): string {
  const d = new Date(at)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** One archived account under "Archived (N)": its name, how it signed in,
 *  when it was archived, and Restore (it comes back inactive; Make active
 *  then checks it). The account 2.1.1-beta.2 registered for this computer's
 *  own sign-in has no Restore (O5): its row says why instead. */
function ArchivedAccountRow({ account, provider, snapshot }: { account: AccountView; provider: ProviderInstallationView; snapshot: AccountsSnapshot }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = accountDisplayName(snapshot, account)
  const method = signInMethodLabel(account, provider)
  const restore = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await providerAccountActions.restore(account.id)
      if (!r.ok) setError(accountFailureText(r))
    } catch {
      setError('That did not work; try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="pt-2" data-testid={`archived-account-${account.id}`}>
      <div className="flex items-center gap-3 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
        <span className="truncate" title={name}>{name}</span>
        {method && <span className="truncate">{noBreakHyphens(method)}</span>}
        {account.archivedAt !== undefined && <span className="truncate" data-testid={`archived-when-${account.id}`}>archived {archivedOn(account.archivedAt)}</span>}
        {provider.enabled && canOfferRestore(account) && (
          <span className="ml-auto"><RowButton onClick={() => { void restore() }} disabled={busy} testId={`archived-restore-${account.id}`}>Restore</RowButton></span>
        )}
      </div>
      {account.external && <MutedLine testId={`archived-retired-${account.id}`}>{externalSignInRetired(provider)}</MutedLine>}
      {error && <ErrorLine testId={`archived-error-${account.id}`}>{error}</ErrorLine>}
    </div>
  )
}

function methodWord(m: PendingSetupView['method']): string {
  switch (m) {
    case 'browser': return 'Browser sign-in'
    case 'device': return 'Device code sign-in'
    case 'apiKey': return 'API key sign-in'
    case 'external': return "This computer's own sign-in"
    default: return 'Sign-in'
  }
}

function PendingSetupRow({ setup, manageable, onResume, replacesName }: { setup: PendingSetupView; manageable: boolean; onResume: () => void; replacesName?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const discard = async () => {
    setBusy(true)
    setError(null)
    const r = await providerAccountActions.abandonSetup(setup.accountId)
    setBusy(false)
    if (!r.ok) setError(accountFailureText(r))
  }
  // A sign in again of an existing account (design 9.2) is never finished as
  // a new account: Discard it, then sign in again.
  const again = setup.replacesAccountId !== undefined
  // One being discarded is finished only by Discard.
  const discarding = setup.state === 'discarding'
  // Its Discard is running now (a Cancel's, or this row's): shown as running
  // until it ends, never offered again meanwhile.
  const discardRunning = setup.discardRunning === true
  const resumable = manageable && !setup.external && !setup.signingIn && !again && !discarding && !discardRunning
  return (
    <div className="py-2" style={{ borderTop: '1px solid var(--border-subtle)' }} data-testid={`pending-setup-${setup.accountId}`}>
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-[12.5px]" style={{ color: 'var(--text-primary)' }}>{again ? `Sign in again${replacesName ? ` for ${replacesName}` : ''}, not finished` : `${methodWord(setup.method)}, not finished`}</div>
          <MutedLine>
            {setup.signingIn ? <span className="relative"><WaitEdge word="Signing in now" appearAfterMs={0} lateAfterMs={WAIT_LATE_USER_MS} testId="pending-setup-signing-wait" /></span>
              : discardRunning ? <span className="relative"><WaitEdge word="Discarding now" appearAfterMs={0} testId="pending-setup-discarding-wait" /></span>
              : discarding ? 'Discarding did not finish; Discard finishes it'
              : again ? 'Discard it, then sign in again'
                : setup.state === 'credentials-written' ? 'Signed in; it still needs a name' : 'Started ' + new Date(setup.createdAt).toLocaleString()}
          </MutedLine>
        </div>
        {resumable && <RowButton onClick={onResume} disabled={busy} testId={`pending-setup-resume-${setup.accountId}`}>Resume</RowButton>}
        {manageable && !discardRunning && <RowButton onClick={() => { void discard() }} disabled={busy || setup.signingIn} testId={`pending-setup-discard-${setup.accountId}`}>Discard</RowButton>}
      </div>
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  )
}

export function ManagedAccountsSection({ providerId }: { providerId: ProviderId }) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  // The setup being resumed in the Add account dialog.
  const [resuming, setResuming] = useState<PendingSetupView | null>(null)
  const provider = providerView(snapshot, providerId)
  if (!snapshot || !provider || !provider.managedAccounts) return null

  const archived = selectArchivedAccounts(snapshot, providerId)
  // A sign in again being run by its own dialog is that dialog's to show.
  // So is a setup its Add account dialog is resuming now.
  const pending = snapshot.pendingSetups.filter((p) => p.providerId === providerId && !(p.replacesAccountId !== undefined && p.signingIn) && p.accountId !== resuming?.accountId)
  const manageable = provider.enabled
  if (archived.length === 0 && pending.length === 0 && !resuming) return null

  return (
    <Section title={provider.displayName} mark={<ProviderMark providerId={providerId} size={16} />} testId={`provider-accounts-${providerId}`}>
      {!manageable && (
        <MutedLine testId={`provider-off-note-${providerId}`}>Turn {provider.displayName} on to manage its accounts.</MutedLine>
      )}
      {archived.length > 0 && (
        <div data-testid={`archived-accounts-${providerId}`}>
          <div className="text-[12px] font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Archived ({archived.length})</div>
          {archived.map((a) => <ArchivedAccountRow key={a.id} account={a} provider={provider} snapshot={snapshot} />)}
        </div>
      )}
      {pending.length > 0 && (
        <div data-testid={`pending-setups-${providerId}`}>
          <div className="text-[12px] font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Unfinished setups</div>
          {pending.map((p) => {
            const replaces = p.replacesAccountId !== undefined ? snapshot.accounts.find((a) => a.id === p.replacesAccountId) : undefined
            return <PendingSetupRow key={p.accountId} setup={p} manageable={manageable} onResume={() => setResuming(p)} {...(replaces ? { replacesName: accountDisplayName(snapshot, replaces) } : {})} />
          })}
        </div>
      )}
      {resuming && <AddProviderAccountDialog provider={provider} resume={resuming} onClose={() => setResuming(null)} />}
    </Section>
  )
}
