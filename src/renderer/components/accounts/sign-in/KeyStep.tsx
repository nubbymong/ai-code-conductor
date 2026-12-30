// The API key step. The field is uncontrolled: the key is never React state.
// Whoever takes it reads and empties the field itself, and the field is emptied
// again when it goes (the panel closes, another card, the state moves on).
// What is kept is only whether something is in it, for the Continue button and
// so that the page is not let go with a key half typed.
import React, { useCallback, useRef, useState } from 'react'
import { useOnChange, usePageKeep, usePartGoneEffect } from '../../../stores/paneOcclusionStore'
import { FORM_LABEL_TRACK } from '../layout'
import { MUTED } from '../usage-parts'
import { API_KEY_LABEL, CANCEL, CONTINUE_WORD, KEY_PLACEHOLDER, keyGoesOnlyTo, keyRefused } from '../words'
import { ActionRow, useSignInLook } from './parts'
import { DialogButton } from '../../ui/Dialog'

export interface KeyStepProps {
  providerName: string
  /** The last refusal's sentence; null: none. */
  sentence: string | null
  /** The field was emptied by a refusal: the key is to be typed again. */
  keyGone: boolean
  /** The field itself, to be read and emptied in one step. */
  onKey: (field: HTMLInputElement | null) => void
  /** The field as it is shown, for whoever empties it when the step ends elsewhere. */
  onField: (field: HTMLInputElement) => void
  onCancel: () => void
}

export function KeyStep({ providerName, sentence, keyGone, onKey, onField, onCancel }: KeyStepProps) {
  const field = useRef<HTMLInputElement>(null)
  const [has, setHas] = useState(false)
  const look = useSignInLook()
  usePageKeep(has)
  // Emptied when it goes (never at a hide), before anything else can see it. The
  // node is kept past React's letting go of it, for that. A hidden page is not
  // drawn when the step ends elsewhere: the run empties the field then (onField).
  const said = useRef(onField)
  said.current = onField
  const attach = useCallback((node: HTMLInputElement | null) => { if (node) { field.current = node; said.current(node) } }, [])
  usePartGoneEffect(() => { if (field.current) field.current.value = '' })
  // A refusal that emptied it takes Continue back until something is typed.
  useOnChange(() => { if (keyGone) setHas(!!field.current?.value) }, [keyGone, sentence])
  // Whoever takes the key empties the field (and the step leaves); a press that
  // is refused before the field is read leaves the key, and Continue, as they are.
  const go = () => {
    if (field.current?.value) onKey(field.current)
  }
  return (
    <div className="flex flex-col gap-2.5" data-testid="sign-in-step-key">
      <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
        <span className="text-[11px]" style={{ color: MUTED }}>{API_KEY_LABEL}</span>
        <input
          ref={attach}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={KEY_PLACEHOLDER}
          aria-describedby="sign-in-key-note"
          aria-invalid={sentence !== null || undefined}
          className="w-full h-8 px-2.5 rounded-lg border text-[12.5px] focus-ring-strong"
          style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          onInput={(e) => setHas((e.currentTarget as HTMLInputElement).value.length > 0)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go() } }}
          data-autofocus=""
          data-testid="sign-in-key"
        />
      </label>
      {sentence !== null ? (
        <p id="sign-in-key-note" className="text-[12px] leading-5" style={{ color: 'var(--status-danger)' }} role="alert" data-testid="sign-in-key-note" data-reason="">{keyRefused(sentence, keyGone)}</p>
      ) : (
        <p id="sign-in-key-note" className="text-[12px] leading-5" style={{ color: MUTED }} data-testid="sign-in-key-note">{keyGoesOnlyTo(providerName)}</p>
      )}
      <ActionRow align="end">
        <DialogButton {...look('ghost')} onClick={onCancel} testId="sign-in-cancel">{CANCEL}</DialogButton>
        <DialogButton {...look('primary')} disabled={!has} onClick={go} testId="sign-in-key-continue">{CONTINUE_WORD}</DialogButton>
      </ActionRow>
    </div>
  )
}
