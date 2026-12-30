// An account's Name and Colour, as the Add account panel and the step after a
// sign-in ask them.
import React, { type Ref } from 'react'
import { IDENTITY_COLOR_KEYS, resolveIdentityColor, type IdentityColorKey } from '../../../../shared/identity-colors'
import { swatchWords } from '../../../../shared/identity-hue-names'
import { FORM_LABEL_TRACK } from '../layout'
import { MUTED } from '../usage-parts'
import { COLOUR_LABEL, NAME_LABEL, NAME_PLACEHOLDER } from '../words'

export interface NameColourFieldsProps {
  name: string
  onName: (name: string) => void
  colourKey: IdentityColorKey
  onColour: (key: IdentityColorKey) => void
  /** Who uses each colour already: those step back and say so. */
  usedBy: ReadonlyMap<string, readonly string[]>
  theme: 'dark' | 'light'
  /** Which form asks: its test ids. */
  where: 'add' | 'sign-in'
  inputRef?: Ref<HTMLInputElement>
  /** Enter in the name field. */
  onEnter?: () => void
  autoFocus?: boolean
}

export function NameColourFields({ name, onName, colourKey, onColour, usedBy, theme, where, inputRef, onEnter, autoFocus }: NameColourFieldsProps) {
  return (
    <>
      <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
        <span className="text-[11px]" style={{ color: MUTED }}>{NAME_LABEL}</span>
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => onName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.() } }}
          maxLength={120}
          placeholder={NAME_PLACEHOLDER}
          className="w-full h-7 px-2 rounded-[6px] border text-[12.5px] focus-ring-strong"
          style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          data-autofocus={autoFocus ? '' : undefined}
          data-testid={where === 'add' ? 'accounts-add-name' : 'sign-in-name'}
        />
      </label>
      <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
        <span className="text-[11px]" style={{ color: MUTED }}>{COLOUR_LABEL}</span>
        <div className="flex flex-wrap gap-2.5 py-1" role="group" aria-label={COLOUR_LABEL}>
          {IDENTITY_COLOR_KEYS.map((k) => {
            const hex = resolveIdentityColor(k, theme)
            const current = k === colourKey
            const users = usedBy.get(k) ?? []
            const words = swatchWords(k, { current, usedBy: [...users] })
            return (
              <button
                key={k}
                type="button"
                aria-pressed={current}
                aria-label={words.label}
                title={words.title}
                onClick={() => onColour(k)}
                className="w-4 h-4 rounded-full focus-ring-strong-outset"
                style={{ backgroundColor: hex, opacity: users.length && !current ? 0.4 : 1, boxShadow: current ? `0 0 0 2px var(--surface-panel), 0 0 0 4px ${hex}` : undefined }}
                data-testid={where === 'add' ? `accounts-add-colour-${k}` : `sign-in-colour-${k}`}
                data-used={users.length ? 'true' : 'false'}
              />
            )
          })}
        </div>
      </div>
    </>
  )
}
