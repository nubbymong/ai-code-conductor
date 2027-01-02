// A run as a shell shows it: the parts (SignInRunView, NamedStep) wired to the
// run's store. The panel and the window draw this one; where a press leads
// (close, back to the form) is theirs. Mounted once per run (keyed by its id);
// a name and colour given in the naming step are kept on the run, so they are
// there when it is shown again.
import React, { useRef, useState } from 'react'
import type { IdentityColorKey } from '../../../../shared/identity-colors'
import { useResolvedTheme } from '../../../hooks/useThemeController'
import { accountDisplayName, providerView, useProviderAccountsStore } from '../../../stores/providerAccountsStore'
import { openSignInAddress } from '../../../stores/signInOutput'
import { signInAttempt, useSignInRunStore, type SignInRun } from '../../../stores/signInRunStore'
import { pendingAccounts } from '../pending'
import { isSigningIn } from '../words'
import { busyLineOf, runOfBusy } from './busy'
import { HoldsPage } from './HoldsPage'
import { NamedStep } from './NamedStep'
import { listedAccounts, suggestNaming, type NamedAccount, type NamingSuggestion } from './naming'
import { SignInRunView } from './SignInRunView'

export interface SignInRunBodyProps {
  run: SignInRun
  /** The page's accounts, for the names and colours taken; none where there is no page. */
  accounts?: readonly NamedAccount[]
  onCancel: () => void
  onOtherWay: () => void
  /** "Close", after files were left behind. */
  onClose: () => void
  onDiscard: () => void
  /** Show: the sign-in that stands in the way of this one's retry. */
  onShow: (runId: string) => void
}

export function SignInRunBody({ run, accounts, onCancel, onOtherWay, onClose, onDiscard, onShow }: SignInRunBodyProps) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const runs = useSignInRunStore((s) => s.runs)
  const theme = useResolvedTheme()
  const providerName = providerView(snapshot, run.providerId)?.displayName ?? run.providerId
  const typed = run.naming?.name ?? null
  const coloured = (run.naming?.colourKey as IdentityColorKey | undefined) ?? null
  const keep = (part: { name?: string; colourKey?: string }) => useSignInRunStore.getState().setNaming(run.id, part)
  // The attempt a note belongs to: the page of an earlier one can answer late, and another view can have tried again.
  const [opened, setOpened] = useState<{ attempt: number; note: string | null } | null>(null)
  const note = opened?.attempt === signInAttempt(run.id) ? opened.note : null
  // What the new name and colour step past: the accounts, then the others being
  // added.
  const listed = accounts ?? listedAccounts(snapshot)
  const cards = pendingAccounts(snapshot, runs, listed)
  const own = cards.find((p) => p.accountId === run.accountId)
  const known = [...listed, ...cards.filter((p) => p !== own)]
  // What is offered is what its card says, for as long as it has one; then what
  // was said last, so it does not go to the next number while its setup is being
  // discarded. A name typed or a colour picked is held apart and does not move.
  const said = useRef<Pick<NamingSuggestion, 'name' | 'colourKey'> | null>(null)
  const suggested = own ?? said.current ?? suggestNaming(run.providerId, providerName, known)
  said.current = suggested

  const offered = run.choice?.name ?? suggested.name
  const name = typed ?? offered
  // A name typed over the one offered, while it is asked: the page is pinned.
  const typedOver = run.state === 'named' && name.trim() !== '' && name !== offered
  const colour = coloured ?? (run.choice?.colourKey as IdentityColorKey | undefined) ?? suggested.colourKey

  const nameOf = (accountId: string | null) => {
    const found = accountId ? snapshot?.accounts.find((a) => a.id === accountId) : undefined
    return found ? accountDisplayName(snapshot, found) : providerName
  }
  const headName = run.kind === 'again' ? nameOf(run.accountId) : run.state === 'named' ? name : run.choice?.name ?? suggested.name
  const busy = busyLineOf(runs, snapshot, run.providerId, providerName, run)
  const ownStillRunning = run.accountId !== null && (
    snapshot?.accounts.find((a) => a.id === run.accountId)?.signingIn === true
    || snapshot?.pendingSetups.find((s) => s.accountId === run.accountId)?.signingIn === true
  )
  const show = () => {
    const id = busy ? runOfBusy(busy) : null
    if (id) onShow(id)
  }

  return (
    <>
    {typedOver && <HoldsPage />}
    <SignInRunView
      run={run}
      providerName={providerName}
      name={headName}
      staysName={run.askedFor ? nameOf(run.askedFor) : undefined}
      retryOff={busy ? { line: busy.line, onShow: show } : ownStillRunning ? { line: isSigningIn(headName) } : null}
      canTryAgain={!(run.kind === 'again' && run.takenUp)}
      note={note}
      onCancel={onCancel}
      onRetry={() => { useSignInRunStore.getState().retry(run.id) }}
      onOtherWay={onOtherWay}
      onKey={(field) => { void useSignInRunStore.getState().sendKey(run.id, field) }}
      onField={(field) => { useSignInRunStore.getState().holdField(run.id, field) }}
      onOpen={(url) => { const attempt = signInAttempt(run.id); openSignInAddress(run.accountId, url, (said) => { if (attempt === signInAttempt(run.id)) setOpened({ attempt, note: said }) }) }}
      onClose={onClose}
      named={(
        <NamedStep
          name={name}
          onName={(next) => keep({ name: next })}
          colourKey={colour}
          onColour={(next) => keep({ colourKey: next })}
          usedBy={suggestNaming(run.providerId, providerName, known).usedBy}
          theme={theme}
          error={run.why ? run.why.message : null}
          onFinish={() => {
            void useSignInRunStore.getState().finish(run.id, {
              // One cleared is the next default name, never the one asked for before.
              name: name.trim() || (run.choice ? suggestNaming(run.providerId, providerName, known).name : suggested.name),
              colourKey: colour,
              throwaway: run.choice?.throwaway ?? false,
              ...(run.choice?.until ? { until: run.choice.until } : {}),
            })
          }}
          onDiscard={onDiscard}
        />
      )}
    />
    </>
  )
}
