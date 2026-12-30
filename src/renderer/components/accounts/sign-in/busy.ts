// Who stands in the way of a new sign-in, as its line says it, and the run
// Show opens: one rule for the panel and the window.
import type { AccountsSnapshot, ProviderId } from '../../../../shared/providers'
import { accountDisplayName } from '../../../stores/providerAccountsStore'
import { busySignIn, useSignInRunStore, type SignInRun } from '../../../stores/signInRunStore'
import { isSigningIn, isStopping, isWaitingForKey } from '../words'

export interface BusyLine {
  line: string
  runId: string | null
  accountId: string | null
}

export function busyLineOf(
  runs: readonly SignInRun[], snapshot: AccountsSnapshot | null, providerId: ProviderId, providerName: string,
  own?: Pick<SignInRun, 'id' | 'accountId'>,
): BusyLine | null {
  const busy = busySignIn(runs, snapshot, providerId, own)
  if (!busy) return null
  const run = busy.runId ? runs.find((r) => r.id === busy.runId) : undefined
  const account = busy.accountId ? snapshot?.accounts.find((a) => a.id === busy.accountId) : undefined
  const name = account ? accountDisplayName(snapshot, account) : run?.choice?.name ?? providerName
  const line = run?.state === 'stopping' ? isStopping(name) : run?.state === 'key' ? isWaitingForKey(name) : isSigningIn(name)
  return { line, runId: busy.runId, accountId: busy.accountId }
}

/** The run to show for it, taken up from the list where no run holds it. */
export function runOfBusy(busy: BusyLine): string | null {
  return busy.runId ?? (busy.accountId ? useSignInRunStore.getState().open(busy.accountId) : null)
}
