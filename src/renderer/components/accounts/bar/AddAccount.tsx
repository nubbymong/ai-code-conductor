// The right bar's add mode (2.1.3-beta.31),
// in place of the page's Add account dialog: the provider, a name
// pre-filled with a default ("Claude Code 10", shared/account-types.ts
// defaultAccountName) and selected so typing replaces it, a colour
// pre-picked from those no account uses (the used ones step back and say who
// has them), the Throwaway tick with its day, then the sign-in. The new
// account joins the top of Available. 2.1.3-beta.32 (the approved "Accounts
// page" mockup v1): no sentence; the tick is "Throwaway
// account" and its day a "Drops to free" row, with no warning under it.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { useOnChange, useOnChangeLayout, usePageKeep } from '../../../stores/paneOcclusionStore'
import { defaultAccountName } from '../../../../shared/account-types'
import { IDENTITY_COLOR_KEYS, resolveIdentityColor, type IdentityColorKey } from '../../../../shared/identity-colors'
import { swatchWords } from '../../../../shared/identity-hue-names'
import type { ProviderId } from '../../../../shared/providers'
import { PROVIDER_NAMES } from '../../../provider-names'
import { DateField } from '../../DateField'
import { RightBarSection } from '../../RightBar'
import { AccountsHarnessMark } from '../AccountCard'
import { firstUnusedColour } from '../dashboard'
import { FORM_LABEL_TRACK } from '../layout'
import type { LedgerItem } from '../ledger'
import type { AddChoice } from '../model'
import { FormRow, MUTED } from '../usage-parts'
import { DROPS_TO_FREE, DROPS_TO_FREE_LABEL, NAME_PLACEHOLDER, NOT_ADDED, THROWAWAY_ACCOUNT } from '../words'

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
}

export function AddAccount({ providers, initialProvider, items, now, theme, onAdd, onAccent }: AddAccountProps) {
  const [providerId, setProviderId] = useState<ProviderId | undefined>(initialProvider && providers.includes(initialProvider) ? initialProvider : providers[0])
  const providerName = providerId ? (PROVIDER_NAMES[providerId] ?? providerId) : ''
  const suggested = providerId ? defaultAccountName(providerName, items.filter((i) => i.providerId === providerId).map((i) => i.name)) : ''
  const usedBy = new Map<string, string[]>()
  for (const i of items) usedBy.set(i.colourKey, [...(usedBy.get(i.colourKey) ?? []), i.name])
  const [name, setName] = useState(suggested)
  const [colourKey, setColourKey] = useState<IdentityColorKey>(() => firstUnusedColour(new Set(usedBy.keys())))
  const [throwaway, setThrowaway] = useState(false)
  const [until, setUntil] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A name typed over the suggestion, a throwaway chosen, or an add under way:
  // its page is pinned, not closed, when another page opens.
  usePageKeep((name.trim() !== '' && name !== suggested) || throwaway || busy)
  const nameRef = useRef<HTMLInputElement>(null)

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
  useOnChangeLayout(() => { nameRef.current?.focus(); nameRef.current?.select() }, [providerId])
  // The head shows the colour picked, before the bar is painted.
  useLayoutEffect(() => { onAccent(colourKey) }, [colourKey, onAccent])

  const signIn = () => {
    if (!providerId || busy) return
    setBusy(true)
    setError(null)
    const typed = name.trim()
    const choice: AddChoice = { name: typed || suggested, ...(!typed || typed === suggested ? { nameIsDefault: true } : {}), colourKey, throwaway, ...(throwaway && until ? { until } : {}) }
    void onAdd(providerId, choice)
      .then((why) => { if (why) setError(why) }, () => setError(NOT_ADDED))
      .finally(() => setBusy(false))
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
        <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Name</span>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); signIn() } }}
            maxLength={120}
            placeholder={NAME_PLACEHOLDER}
            className="w-full h-7 px-2 rounded-[6px] border text-[12.5px] focus-ring-strong"
            style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            data-testid="accounts-add-name"
          />
        </label>
        <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Colour</span>
          <div className="flex flex-wrap gap-2.5 py-1" role="group" aria-label="Colour">
            {IDENTITY_COLOR_KEYS.map((k) => {
              const hex = resolveIdentityColor(k, theme)
              const current = k === colourKey
              const users = usedBy.get(k) ?? []
              const words = swatchWords(k, { current, usedBy: users })
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={current}
                  aria-label={words.label}
                  title={words.title}
                  onClick={() => setColourKey(k)}
                  className="w-4 h-4 rounded-full focus-ring-strong-outset"
                  style={{ backgroundColor: hex, opacity: users.length && !current ? 0.4 : 1, boxShadow: current ? `0 0 0 2px var(--surface-panel), 0 0 0 4px ${hex}` : undefined }}
                  data-testid={`accounts-add-colour-${k}`}
                  data-used={users.length ? 'true' : 'false'}
                />
              )
            })}
          </div>
        </div>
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
      </div>
    </RightBarSection>
  )
}
