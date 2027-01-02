// "Sign in again" before anything runs, with what has been chosen: the panel
// and the window both draw it, so the question, the ways and the button are one
// thing. It starts nothing itself: it hands the host the start it asked for,
// with what was chosen, so a sign-in that is stopped comes back to it.
import React, { useLayoutEffect, useState } from 'react'
import type { IdentityColorKey } from '../../../../shared/identity-colors'
import { resolveIdentityColor } from '../../../../shared/identity-colors'
import { SIGN_IN_METHODS, type AccountView, type SignInMethod } from '../../../../shared/providers'
import { useResolvedTheme } from '../../../hooks/useThemeController'
import { accountDisplayName, providerView, signInAgainMethods, useProviderAccountsStore } from '../../../stores/providerAccountsStore'
import { useSignInRunStore, type StartSignIn } from '../../../stores/signInRunStore'
import { CHOOSE_ACCOUNT_FIRST, CONTINUE_WORD, NO_WAY_FOR_ACCOUNT, sameAccountHint, SIGN_IN } from '../words'
import { pendingAccounts } from '../pending'
import { busyLineOf, runOfBusy } from './busy'
import { HoldsPage } from './HoldsPage'
import { NameColourFields } from './NameColourFields'
import { listedAccounts, suggestNaming, type NamedAccount } from './naming'
import { SignInAgainForm, type AgainAnswer } from './SignInAgainForm'

/** What has been chosen: given back to open the form as it was left. */
export interface AgainDraft {
  answer: AgainAnswer | null
  method?: SignInMethod
  name?: string
  colourKey?: IdentityColorKey
}

export interface SignInAgainStepProps {
  account: AccountView
  draft?: AgainDraft
  /** The page's accounts, for the names and colours taken; none where there is no page. */
  accounts?: readonly NamedAccount[]
  onStart: (input: StartSignIn, draft: AgainDraft) => void
  /** Show the sign-in that stands in the way. */
  onShow: (runId: string) => void
  /** The colour of the new account while "A different account" is chosen, else
   *  null: the host's title and accent follow it. */
  onNaming?: (colourKey: IdentityColorKey | null) => void
}

export function SignInAgainStep({ account, draft, accounts, onStart, onShow, onNaming }: SignInAgainStepProps) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const runs = useSignInRunStore((s) => s.runs)
  const theme = useResolvedTheme()
  const providerId = account.providerId
  const provider = providerView(snapshot, providerId)
  const providerName = provider?.displayName ?? providerId

  const [answer, setAnswer] = useState<AgainAnswer | null>(draft?.answer ?? null)
  const [picked, setPicked] = useState<SignInMethod | null>(draft?.method ?? null)
  const [typed, setTyped] = useState<string | null>(draft?.name ?? null)
  const [coloured, setColoured] = useState<IdentityColorKey | null>(draft?.colourKey ?? null)
  // What the new name and colour step past: the accounts, then those being added.
  const listed = accounts ?? listedAccounts(snapshot)
  const known = [...listed, ...pendingAccounts(snapshot, runs, listed)]
  // The suggestion offered when the form opened: it does not move under a name
  // being typed.
  const [suggested] = useState(() => suggestNaming(providerId, providerName, known))
  const different = answer === 'different'
  // A name typed over the one offered: the page is pinned, not closed.
  const typedOver = typed !== null && typed.trim() !== '' && typed !== suggested.name
  const colour = coloured ?? suggested.colourKey
  // Before the panel is painted, so its head never shows the other title first.
  useLayoutEffect(() => { onNaming?.(different ? colour : null) }, [different, colour, onNaming])

  if (!provider) return null

  const again = signInAgainMethods(provider, account)
  const methods: readonly SignInMethod[] = different ? SIGN_IN_METHODS.filter((m) => provider.signInMethods[m]?.enabled) : again.methods
  // The way chosen, else the account's recorded one (also for a different account), else the first.
  const recordedWay = again.preselected && methods.includes(again.preselected) ? again.preselected : null
  const method = picked && methods.includes(picked) ? picked : recordedWay ?? methods[0] ?? null
  const nameShown = typed ?? suggested.name
  // Who stands in the way of a new sign-in, and its line.
  const busy = busyLineOf(runs, snapshot, providerId, providerName)

  const go = () => {
    if (!method || !answer) return
    const chosen: AgainDraft = { answer, method, ...(typed === null ? {} : { name: typed }), ...(coloured === null ? {} : { colourKey: coloured }) }
    if (answer === 'same') onStart({ kind: 'again', providerId, accountId: account.id, method, sameAccount: true }, chosen)
    else onStart({ kind: 'add', providerId, method, choice: { name: nameShown.trim() || suggested.name, colourKey: colour, throwaway: false } }, chosen)
  }

  return (
    <>
    {typedOver && <HoldsPage />}
    <SignInAgainForm
      providerId={providerId}
      name={accountDisplayName(snapshot, account)}
      hex={resolveIdentityColor((snapshot?.identities.find((i) => i.id === account.identityId)?.colourKey ?? suggested.colourKey) as IdentityColorKey, theme)}
      answer={answer}
      onAnswer={setAnswer}
      sameHint={sameAccountHint(account)}
      methods={methods}
      method={method}
      onMethod={setPicked}
      experimental={(m) => provider.signInMethods[m]?.labelExperimental === true}
      recorded={(again.methods as readonly string[]).includes(account.authMethod) ? account.authMethod as SignInMethod : null}
      none={NO_WAY_FOR_ACCOUNT}
      naming={(
        <NameColourFields name={nameShown} onName={setTyped} colourKey={colour} onColour={setColoured}
          usedBy={suggestNaming(providerId, providerName, known).usedBy} theme={theme} where="sign-in" />
      )}
      why={busy?.line ?? (answer === null ? CHOOSE_ACCOUNT_FIRST : null)}
      onShow={busy ? () => { const id = runOfBusy(busy); if (id) onShow(id) } : undefined}
      goLabel={method === 'apiKey' ? CONTINUE_WORD : SIGN_IN}
      onGo={go}
    />
    </>
  )
}
