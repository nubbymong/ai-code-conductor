// The right bar's add mode (2.1.3-beta.31),
// in place of the page's Add account dialog: the provider, a name
// pre-filled with a default ("Claude Code 10", shared/account-types.ts
// defaultAccountName) and selected so typing replaces it, a colour
// pre-picked from those no account uses (the used ones step back and say who
// has them), the Throwaway tick with its day, then the sign-in. The new
// account joins the top of Available. 2.1.3-beta.32 (the approved "Accounts
// page" mockup v1): no sentence; the tick is "Throwaway
// account" and its day a "Drops to free" row, with no warning under it.
// 2.2.0: a provider with accounts of its own (the app signs them in) says
// "Sign in with" here, under the name and colour; the press starts its
// sign-in, and the panel shows it.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { useOnChange, useOnChangeLayout, usePageKeep } from '../../../stores/paneOcclusionStore'
import { type IdentityColorKey } from '../../../../shared/identity-colors'
import { SIGN_IN_METHODS, type AccountsSnapshot, type ProviderId, type SignInMethod } from '../../../../shared/providers'
import { PROVIDER_NAMES } from '../../../provider-names'
import { providerView } from '../../../stores/providerAccountsStore'
import { useSignInRunStore } from '../../../stores/signInRunStore'
import { DateField } from '../../DateField'
import { RightBarSection } from '../../RightBar'
import { AccountsHarnessMark } from '../AccountCard'
import { FORM_LABEL_TRACK } from '../layout'
import type { LedgerItem } from '../ledger'
import type { AddChoice } from '../model'
import { mayMoveFocus } from './focus'
import { busyLineOf, runOfBusy } from '../sign-in/busy'
import { NameColourFields } from '../sign-in/NameColourFields'
import { suggestNaming } from '../sign-in/naming'
import { SignInGo } from '../sign-in/SignInGo'
import { SignInWays } from '../sign-in/SignInWays'
import { FormRow, MUTED } from '../usage-parts'
import { CONTINUE_WORD, DROPS_TO_FREE, DROPS_TO_FREE_LABEL, NOT_ADDED, SIGN_IN, THROWAWAY_ACCOUNT, noWayHere } from '../words'

/** What the form held when a sign-in was started from it, to put back when the
 *  user comes back to it. */
export interface AddDraft {
  providerId: ProviderId
  /** The typed name; absent: the suggested one stood. */
  name?: string
  colourKey?: IdentityColorKey
  throwaway?: boolean
  until?: string
  method?: SignInMethod
}

export interface AddAccountProps {
  /** The providers an account can be added for, in the overview's order. */
  providers: readonly ProviderId[]
  /** The provider first chosen (the pressed tile's, else the first). */
  initialProvider?: ProviderId
  /** Every account on the page: the names a default steps past, the colours in use. */
  items: readonly LedgerItem[]
  now: number
  theme: 'dark' | 'light'
  onAdd: (providerId: ProviderId, choice: AddChoice) => Promise<string | null>
  /** The colour picked, for the bar's head (its chip and its rail). */
  onAccent: (colourKey: IdentityColorKey) => void
  /** The accounts list: says which providers sign in here, and how. */
  snapshot: AccountsSnapshot | null
  /** Names and colours of the accounts being added, stepped past as accounts are. */
  taken?: readonly { providerId: ProviderId; name: string; colourKey: string }[]
  /** What the form held when the sign-in being left was started. */
  draft?: AddDraft
  /** The bar came back to the form by itself (a sign-in stopped): it takes
   *  the focus only from the bar or from nothing. */
  comeback?: boolean
  /** Show: the sign-in that stands in the way of a new one. */
  onShow: (runId: string) => void
}

export function AddAccount({ providers, initialProvider, items, now, theme, onAdd, onAccent, snapshot, taken = [], draft, comeback, onShow }: AddAccountProps) {
  const first = draft?.providerId ?? initialProvider
  const [providerId, setProviderId] = useState<ProviderId | undefined>(first && providers.includes(first) ? first : providers[0])
  const providerName = providerId ? (PROVIDER_NAMES[providerId] ?? providerId) : ''
  const offered = suggestNaming(providerId, providerName, [...items, ...taken])
  const suggested = providerId ? offered.name : ''
  const usedBy = offered.usedBy
  const [name, setName] = useState(() => draft?.name ?? suggested)
  const [colourKey, setColourKey] = useState<IdentityColorKey>(() => draft?.colourKey ?? offered.colourKey)
  const [throwaway, setThrowaway] = useState(draft?.throwaway === true)
  const [until, setUntil] = useState<string | undefined>(draft?.until)
  const [picked, setPicked] = useState<SignInMethod | null>(draft?.method ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A name typed over the suggestion, a throwaway chosen, or an add under way:
  // its page is pinned, not closed, when another page opens.
  usePageKeep((name.trim() !== '' && name !== suggested) || throwaway || busy)
  const nameRef = useRef<HTMLInputElement>(null)
  const goRef = useRef<HTMLDivElement>(null)

  // A provider whose accounts the app signs in itself: its ways, and who stands
  // in the way of a new sign-in of it.
  const provider = providerId ? providerView(snapshot, providerId) : undefined
  const signsIn = !!provider?.managedAccounts
  const runs = useSignInRunStore((s) => s.runs)
  const stands = signsIn && providerId ? busyLineOf(runs, snapshot, providerId, providerName) : null
  const methods = signsIn && provider ? SIGN_IN_METHODS.filter((m) => provider.signInMethods[m]?.enabled) : []
  const method = picked && methods.includes(picked) ? picked : methods[0] ?? null

  // Another provider (or another account named meanwhile): its own default,
  // selected so typing replaces it, but only while the field still holds the
  // last suggestion (or nothing); a name typed in it stays.
  const lastSuggested = useRef(suggested)
  useOnChange(() => {
    const was = lastSuggested.current
    lastSuggested.current = suggested
    setName((cur) => (cur.trim() === '' || cur === was ? suggested : cur))
  }, [suggested])
  // Not at a show of a hidden page: a name half typed is not selected for the next key to replace.
  // Back from a sign-in that was stopped, the focus is on the button that starts it.
  const returned = useRef(!!draft)
  const unasked = useRef(!!comeback)
  useOnChangeLayout(() => {
    const may = !unasked.current || mayMoveFocus()
    unasked.current = false
    const back = returned.current
    returned.current = false
    if (!may) return
    if (back) { goRef.current?.querySelector<HTMLElement>('[data-testid="accounts-add-sign-in"]')?.focus(); return }
    nameRef.current?.focus()
    nameRef.current?.select()
  }, [providerId])
  // The head shows the colour picked, before the bar is painted.
  useLayoutEffect(() => { onAccent(colourKey) }, [colourKey, onAccent])

  const signIn = () => {
    if (!providerId || busy || (signsIn && (stands || !method))) return
    setBusy(true)
    setError(null)
    const typed = name.trim()
    const choice: AddChoice = {
      name: typed || suggested, ...(!typed || typed === suggested ? { nameIsDefault: true } : {}), colourKey, throwaway,
      ...(throwaway && until ? { until } : {}), ...(signsIn && method ? { method } : {}),
    }
    void onAdd(providerId, choice)
      .then((why) => { if (why) setError(why) }, () => setError(NOT_ADDED))
      .finally(() => setBusy(false))
  }

  const show = () => {
    const id = stands ? runOfBusy(stands) : null
    if (id) onShow(id)
  }

  return (
    <RightBarSection testId="accounts-add-form">
      <div className="flex flex-col gap-2.5">
        {providers.length > 1 && (
          <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
            <span className="text-[11px]" style={{ color: MUTED }}>Provider</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Provider">
              {/* The mockup's provider buttons (`.segc`, review F2): the
                  harness pill's logo, then the name; the one chosen raised. */}
              {providers.map((p) => {
                const on = p === providerId
                return (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setProviderId(p)}
                    className="inline-flex items-center gap-[7px] h-7 pl-2 pr-2.5 rounded-[7px] border text-[12px] font-semibold whitespace-nowrap focus-ring [&>span]:pointer-events-none"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      background: on ? 'var(--surface-overlay)' : 'var(--surface-sunken)',
                      // The mockup's `.segc.on`: raised by the app's own top highlight.
                      boxShadow: on ? 'var(--highlight-inset)' : undefined,
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                    data-testid={`accounts-add-provider-${p}`}
                  >
                    <span className="inline-flex" style={{ opacity: on ? 1 : 0.6 }} data-testid="accounts-add-provider-pill"><AccountsHarnessMark providerId={p} decorative /></span>
                    {PROVIDER_NAMES[p] ?? p}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <NameColourFields name={name} onName={setName} colourKey={colourKey} onColour={setColourKey} usedBy={usedBy} theme={theme} where="add" inputRef={nameRef} onEnter={signIn} />
        <label className="flex items-center gap-2 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={throwaway} onChange={(e) => setThrowaway(e.target.checked)} data-testid="accounts-add-throwaway" />
          {THROWAWAY_ACCOUNT}
        </label>
        {throwaway && (
          <FormRow label={DROPS_TO_FREE} testId="accounts-add-throwaway-day">
            <DateField value={until} onChange={setUntil} label={DROPS_TO_FREE_LABEL} now={() => new Date(now)} testId="accounts-add-throwaway-date" />
          </FormRow>
        )}
        {/* "Not added", then the reason the system gave as data (D57): one
            cut line, whole in its hover. */}
        {error && (
          <div className="flex flex-col min-w-0 text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} role="alert" data-testid="accounts-add-error">
            <span>{NOT_ADDED}</span>
            {error !== NOT_ADDED && <span className="truncate min-w-0" title={error} data-reason="" data-testid="accounts-add-error-reason">{error}</span>}
          </div>
        )}
        {signsIn && (
          <div className="flex flex-col gap-2.5 pt-1" ref={goRef} data-testid="accounts-add-ways">
            <SignInWays providerId={providerId!} methods={methods} chosen={method} onChoose={setPicked} experimental={(m) => provider!.signInMethods[m]?.labelExperimental === true} none={noWayHere(providerName)} />
            <SignInGo label={method === 'apiKey' ? CONTINUE_WORD : SIGN_IN} why={stands?.line ?? null} onShow={show} off={method === null || busy} onGo={signIn} testId="accounts-add-sign-in" />
          </div>
        )}
        {!signsIn && (
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={signIn}
              disabled={!providerId || busy}
              className="h-8 px-3 rounded-[7px] text-[12.5px] font-medium focus-ring disabled:opacity-40"
              style={{ background: 'var(--brand)', color: 'var(--surface-stage)' }}
              data-testid="accounts-add-sign-in"
            >
              {busy ? 'Adding...' : 'Sign in'}
            </button>
          </div>
        )}
      </div>
    </RightBarSection>
  )
}
