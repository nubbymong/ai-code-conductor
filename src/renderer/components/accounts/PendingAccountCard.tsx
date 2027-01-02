// The card of an account being added (2.2.0, the approved "Codex sign-in"
// drawing): the shape of an account's card, with nothing an account has that
// this has not yet (no menu, details, usage, role, sessions or throwaway). A
// press opens its sign-in, or the step that finishes it, in the panel.
import React from 'react'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { harnessName } from '../sidebar/Badges'
import { CARD_HOVER_CLASS, machineCardStyle, stepBackClass } from '../MachineRows'
import { ColourChip, titleWhenCut } from '../rows/RowParts'
import { AccountHarnessPill, CardPill, SignInDot } from './AccountCard'
import { CARD_PAD, CARD_ROWS, CARD_TRACKS } from './layout'
import type { PendingAccount, PendingState } from './pending'
import { CardSigning, SIGNING_WORDS } from './sign-in/CardSigning'
import { MUTED } from './usage-parts'
import { UsagePie } from './UsagePie'
import { CARD_FINISH, CARD_SIGN_IN_NOW, FIGURE_NO_SESSION, SIGNED_IN_WORD, pendingCardLabel } from './words'

/** The words at the end of the card's second row. */
export const PENDING_WORDS: Readonly<Record<PendingState, string>> = {
  ...SIGNING_WORDS,
  finish: CARD_FINISH,
  'sign-in': CARD_SIGN_IN_NOW,
}

export interface PendingAccountCardProps {
  card: PendingAccount
  theme: 'dark' | 'light'
  /** The panel is on this one. */
  selected: boolean
  /** While another card is open. */
  stepBack?: boolean
  onOpen: (accountId: string) => void
}

export function PendingAccountCard({ card, theme, selected, stepBack = false, onOpen }: PendingAccountCardProps) {
  const colour = resolveIdentityColor(card.colourKey, theme)
  const word = PENDING_WORDS[card.state]
  const step = stepBackClass(stepBack && card.state !== 'sign-in')
  const open = () => onOpen(card.accountId)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={pendingCardLabel(card.name, harnessName(card.providerId), word)}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } }}
      className={`group/card ${CARD_HOVER_CLASS} relative isolate grid ${CARD_ROWS} gap-y-2.5 min-w-0 ${CARD_PAD} rounded-[10px] cursor-pointer focus-ring`}
      style={machineCardStyle(selected, false, colour, true)}
      data-testid="accounts-pending-card"
      data-account-key={`${card.providerId}:${card.accountId}`}
      data-state={card.state}
      data-selected={selected ? 'true' : 'false'}
      data-colour={card.colourKey}
    >
      <span className={`flex items-center gap-2 min-w-0 ${step}`}>
        <AccountHarnessPill providerId={card.providerId} />
        <ColourChip colour={colour} aria-hidden />
        <span className="text-[14px] leading-5 font-medium truncate min-w-0" style={{ color: 'var(--text-primary)' }} onMouseEnter={titleWhenCut(card.name)} data-testid="accounts-pending-name">{card.name}</span>
      </span>
      <span className={`grid ${CARD_TRACKS} items-center min-w-0`}>
        <span className={`flex items-center gap-2 min-w-0 ${step}`}>
          <UsagePie used={null} band="none" label={FIGURE_NO_SESSION} testId="accounts-card-pie" />
          <span className="text-[12px] leading-[30px] truncate" style={{ color: MUTED }}>{FIGURE_NO_SESSION}</span>
        </span>
        <span />
        <span className="inline-flex items-center gap-1.5 justify-self-end" data-testid="accounts-pending-state">
          {card.state === 'sign-in' && <CardPill onPress={open} testId="accounts-pending-sign-in" tone="urgent">{word}</CardPill>}
          {card.state === 'finish' && (
            <>
              <CardPill onPress={open} testId="accounts-pending-finish" tone="quiet">{word}</CardPill>
              <SignInDot cell={{ text: SIGNED_IN_WORD, tone: 'plain' }} />
            </>
          )}
          {(card.state === 'key' || card.state === 'signing-in' || card.state === 'stopping') && <CardSigning state={card.state} />}
        </span>
      </span>
    </div>
  )
}
