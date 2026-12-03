// An account's name or colour changed both in this app and in its provider
// (nubbymong/aicc_planning#499, moved from the top of Settings, Accounts to
// the top of the Accounts page, its words unchanged): the user keeps one.
// Quiet: it stops nothing, so it is not coloured as a warning.
import React, { useState } from 'react'
import type { AccountsSnapshot, IdentityConflictView } from '../../../shared/providers'
import { resolveIdentityColor, type IdentityColorKey } from '../../../shared/identity-colors'
import { providerView } from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { LineButton } from './usage-parts'
import { TONE_COLOUR } from './SignInLayers'
import type { ActionResult } from './model'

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
    const r = await onResolve(conflict, keep).catch((): ActionResult => ({ ok: false, message: 'That did not work; try again.' }))
    setBusy(false)
    if (!r.ok) setError(r.message)
  }
  const dot = (key: string) => (
    <span className="inline-block w-2.5 h-2.5 rounded-[3px] align-middle mx-0.5" style={{ background: resolveIdentityColor(key as IdentityColorKey, theme) }} aria-label={key} />
  )
  const testId = `identity-conflict-${conflict.identityId}-${conflict.field}`
  return (
    <div className="flex items-start gap-3 py-2 px-3 mt-2 rounded-[6px] border text-[12px] leading-5" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }} role="status" data-testid={testId}>
      <div className="flex-1 min-w-0">
        {conflict.field === 'friendlyName'
          ? <>An account’s name was changed both here and in {provider}. This app has “{conflict.registryValue}”; {provider} has “{conflict.legacyValue}”.</>
          : <>An account’s colour was changed both here and in {provider}. This app has {dot(conflict.registryValue)}; {provider} has {dot(conflict.legacyValue)}.</>}
        {error && <p role="alert" style={{ color: TONE_COLOUR.danger }} data-testid={`${testId}-error`}>{error}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <LineButton onClick={() => { void resolve('registry') }} disabled={busy} testId={`${testId}-keep-registry`}>Keep this app’s</LineButton>
        <LineButton onClick={() => { void resolve('legacy') }} disabled={busy} testId={`${testId}-keep-legacy`}>{`Use ${provider}’s`}</LineButton>
      </div>
    </div>
  )
}
