// An account's name or colour changed both in this app and in its provider
// (nubbymong/aicc_planning#499, moved from the top of Settings, Accounts to
// the top of the Accounts page): the user keeps one. Since 2.1.3-beta.32
// (planning #565) it says "Name differs" or "Colour differs" with the two
// values beside it, its sentence the hover. Quiet: it stops nothing, so it
// is not coloured as a warning.
import React, { useState } from 'react'
import type { AccountsSnapshot, IdentityConflictView } from '../../../shared/providers'
import { resolveIdentityColor, type IdentityColorKey } from '../../../shared/identity-colors'
import { providerView } from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { ColourChip, LineButton } from '../rows/RowParts'
import { TONE_COLOUR } from './SignInLayers'
import type { ActionResult } from './model'
import { MUTED } from './usage-parts'
import { COLOUR_DIFFERS, DID_NOT_WORK, NAME_DIFFERS, conflictTitle } from './words'

export function ConflictBanner({ conflict, snapshot, theme, onResolve }: {
  conflict: IdentityConflictView
  snapshot: AccountsSnapshot
  theme: 'dark' | 'light'
  onResolve: (conflict: IdentityConflictView, keep: 'registry' | 'legacy') => Promise<ActionResult>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const provider = providerView(snapshot, conflict.providerId)?.displayName ?? PROVIDER_NAMES[conflict.providerId]
  const resolve = async (keep: 'registry' | 'legacy') => {
    setBusy(true)
    setError(null)
    const r = await onResolve(conflict, keep).catch((): ActionResult => ({ ok: false, message: DID_NOT_WORK }))
    setBusy(false)
    if (!r.ok) setError(r.message)
  }
  const dot = (key: string) => (
    <ColourChip colour={resolveIdentityColor(key as IdentityColorKey, theme)} className="align-middle mx-0.5" aria-label={key} />
  )
  const testId = `identity-conflict-${conflict.identityId}-${conflict.field}`
  const name = conflict.field === 'friendlyName'
  // This app's value, then the provider's: the order of the Keep and Use
  // buttons. A name is data (in quotes); a colour, its chip.
  const value = (v: string, side: 'registry' | 'legacy') => (
    <span className="min-w-0 truncate" data-testid={`${testId}-${side}`}>{name ? `“${v}”` : dot(v)}</span>
  )
  return (
    <div className="flex items-start gap-3 py-2 px-3 mt-2 rounded-[6px] border text-[12px] leading-5" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }} role="status" data-testid={testId}>
      <div className="flex-1 min-w-0">
        <span className="inline-flex items-center gap-2 min-w-0 max-w-full" title={conflictTitle(conflict.field, provider, conflict.registryValue, conflict.legacyValue)} data-testid={`${testId}-state`}>
          <span className="shrink-0">{name ? NAME_DIFFERS : COLOUR_DIFFERS}</span>
          {value(conflict.registryValue, 'registry')}
          <span aria-hidden style={{ color: MUTED }}>·</span>
          {value(conflict.legacyValue, 'legacy')}
        </span>
        {/* Main's own words: data (D57), one cut line, whole in its hover. */}
        {error && <p role="alert" className="truncate" style={{ color: TONE_COLOUR.danger }} title={error} data-reason="" data-testid={`${testId}-error`}>{error}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <LineButton onClick={() => { void resolve('registry') }} disabled={busy} testId={`${testId}-keep-registry`}>Keep this app’s</LineButton>
        <LineButton onClick={() => { void resolve('legacy') }} disabled={busy} testId={`${testId}-keep-legacy`}>{`Use ${provider}’s`}</LineButton>
      </div>
    </div>
  )
}
