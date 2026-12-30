// The small step after a sign-in that asked no name: Name and Colour, then
// Discard or Add account. Also where main would not add it.
import React from 'react'
import type { IdentityColorKey } from '../../../../shared/identity-colors'
import { DialogButton } from '../../ui/Dialog'
import { ADD_ACCOUNT_GO, DISCARD_WORD } from '../words'
import { NameColourFields } from './NameColourFields'
import { ActionRow, useSignInLook } from './parts'

export interface NamedStepProps {
  name: string
  onName: (name: string) => void
  colourKey: IdentityColorKey
  onColour: (key: IdentityColorKey) => void
  usedBy: ReadonlyMap<string, readonly string[]>
  theme: 'dark' | 'light'
  /** Why main would not add it, or not remove it. */
  error: string | null
  onFinish: () => void
  onDiscard: () => void
}

export function NamedStep({ name, onName, colourKey, onColour, usedBy, theme, error, onFinish, onDiscard }: NamedStepProps) {
  const look = useSignInLook()
  return (
    <div className="flex flex-col gap-2.5" data-testid="sign-in-named">
      <NameColourFields name={name} onName={onName} colourKey={colourKey} onColour={onColour} usedBy={usedBy} theme={theme} where="sign-in" onEnter={onFinish} autoFocus />
      {error !== null && <p className="text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} role="alert" data-reason="" data-testid="sign-in-error">{error}</p>}
      <ActionRow align="end">
        <DialogButton {...look('ghost')} onClick={onDiscard} testId="sign-in-discard">{DISCARD_WORD}</DialogButton>
        <DialogButton {...look('primary')} onClick={onFinish} testId="sign-in-finish">{ADD_ACCOUNT_GO}</DialogButton>
      </ActionRow>
    </div>
  )
}
