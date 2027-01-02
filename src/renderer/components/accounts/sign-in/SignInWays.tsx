// "Sign in with": the ways to sign an account in, one chosen.
import React from 'react'
import type { ProviderId, SignInMethod } from '../../../../shared/providers'
import { Pill } from '../../settings/accounts/accounts-ui'
import { EXPERIMENTAL_WAY, SIGN_IN_WITH, USED_BEFORE, signInWayWords } from '../words'
import { RadioRows } from './parts'

const ICON = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const WAY_ICONS: Record<SignInMethod, React.ReactNode> = {
  browser: <svg {...ICON}><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 6h12" /></svg>,
  device: <svg {...ICON}><rect x="4.5" y="1.5" width="7" height="13" rx="1.5" /><path d="M7 12h2" /></svg>,
  apiKey: <svg {...ICON}><circle cx="5" cy="11" r="3" /><path d="M7.2 8.8 13 3M10.5 5.5 12.5 7.5" /></svg>,
}

export interface SignInWaysProps {
  providerId: ProviderId
  methods: readonly SignInMethod[]
  chosen: SignInMethod | null
  onChoose: (method: SignInMethod) => void
  experimental: (method: SignInMethod) => boolean
  /** The way the account was last signed in with: marked "Used before". */
  recorded?: SignInMethod | null
  /** What stands in the list's place when no way is offered. */
  none: string
  autoFocus?: boolean
  dimmed?: boolean
}

export function SignInWays({ providerId, methods, chosen, onChoose, experimental, recorded, none, autoFocus, dimmed }: SignInWaysProps) {
  return (
    <div className="flex flex-col gap-1.5" data-testid="sign-in-ways">
      <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>{SIGN_IN_WITH}</span>
      {methods.length === 0 ? (
        <p className="rounded-[9px] border px-3 py-2.5 text-[12.5px] leading-5 text-balance" style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-stage)', color: 'var(--text-primary)' }} data-testid="sign-in-no-way">{none}</p>
      ) : (
        <RadioRows
          label={SIGN_IN_WITH}
          group="way"
          autoFocus={autoFocus}
          dimmed={dimmed}
          chosen={chosen}
          onChoose={(k) => onChoose(k as SignInMethod)}
          rows={methods.map((m) => {
            const words = signInWayWords(providerId, m)
            const pill = m === recorded
              ? <Pill tone="muted">{USED_BEFORE}</Pill>
              : experimental(m) ? <Pill tone="muted">{EXPERIMENTAL_WAY}</Pill> : null
            return { key: m, title: words.title, sub: words.sub, icon: WAY_ICONS[m], pill }
          })}
        />
      )}
    </div>
  )
}
