// An open line's sign-in layers on the Accounts page
// (nubbymong/aicc_planning#499): one row of the open part's form per layer,
// named in the label track, with its state and its actions on one line.
//  - The provider's own sign-in on this computer (the CLI's): its flow and
//    Change for a profile, its method for a registry account, Sign in again,
//    and Check sign-in where the provider can say.
//  - The web session (claude.ai, chatgpt.com) that opens the account's
//    artifacts: Sign in, Open my artifacts, Sign out.
// The setup token (#500) adds a row of its own after these; the page passes
// it in (OpenPart's `tokenRow`), so this file does not change for it.
import React, { useState } from 'react'
import {
  CLI_AUTH_METHODS, CLI_AUTH_METHOD_LABELS, CLI_AUTH_METHOD_SHORT_LABELS, DEFAULT_CLI_AUTH_METHOD, type CliAuthMethod,
} from '../../../shared/account-web-session'
import { canOfferCheckSignIn, canOfferSignInAgain, providerView, signInMethodLabel } from '../../stores/providerAccountsStore'
import { DIALOG_INPUT_STYLE } from '../ui/Dialog'
import { FormRow, LineButton, MUTED, TextButton } from './usage-parts'
import { claudeWebState, codexWebState, endDate, signInDateLine, type CellText, type CellTone, type LedgerItem } from './ledger'
import type { AccountKey, AccountsPageActions, AccountsPageData, ActionResult } from './model'

export const TONE_COLOUR: Readonly<Record<CellTone, string>> = {
  plain: 'var(--text-secondary)',
  muted: 'var(--text-muted)',
  warning: 'var(--status-warning)',
  danger: 'var(--status-danger)',
}

export interface SignInLayersProps {
  item: LedgerItem
  data: AccountsPageData
  actions: AccountsPageActions
  /** The provider's name, as the registry gives it. */
  providerName: string
  /** What the line's Sign-in cell says (the date line is said here only
   *  when the cell names a problem instead). */
  signIn: CellText
  /** The account must sign in again: its Usage cell carries the button. */
  blocked: boolean
  parked: boolean
  /** A change is in flight on this line: the layer's buttons wait. */
  busy: boolean
  onSignInAgain: (key: AccountKey) => void
  /** Runs a change, shows its answer on the line, and keeps the line busy
   *  while it runs. */
  run: (op: () => Promise<ActionResult>) => void
}

/** The provider's own sign-in on this computer. */
export function CliLayer({ item, data, actions, providerName, signIn, blocked, parked, busy, onSignInAgain, run }: SignInLayersProps) {
  const [changing, setChanging] = useState(false)
  const now = data.now
  const key = item.account
  if (item.source === 'profile') {
    const method: CliAuthMethod = data.profiles.cliAuthMethod[key.id] ?? DEFAULT_CLI_AUTH_METHOD
    const expiry = item.auth?.refreshTokenExpiresAt
    const hasExpiry = typeof expiry === 'number' && Number.isFinite(expiry) && expiry > 0
    // The Sign-in cell says the date unless it names a problem; only then
    // does this layer say it, in the same grammar.
    const dateShown = hasExpiry && signIn.text === endDate(expiry, now).text
    const dateLine = hasExpiry && !dateShown && !blocked ? signInDateLine(expiry, now) : null
    const mismatch = item.auth?.identityMismatch && !blocked
      ? `Labelled ${item.auth.accountEmail} but signed in as ${item.auth.oauthEmail}.`
      : null
    return (
      <>
        <FormRow label={providerName} testId="accounts-layer-cli">
          {changing
            ? (
              <select
                value={method}
                autoFocus
                onChange={(e) => { const m = e.target.value as CliAuthMethod; setChanging(false); run(() => actions.setAuthMethod(key.id, m)) }}
                onBlur={() => setChanging(false)}
                aria-label="Sign-in flow"
                className="relative z-[1] max-w-full h-6 px-1 rounded-[6px] border text-[12px] focus-ring-strong"
                style={DIALOG_INPUT_STYLE}
                data-testid="accounts-auth-method-select"
              >
                {CLI_AUTH_METHODS.map((m) => <option key={m} value={m}>{CLI_AUTH_METHOD_LABELS[m]}</option>)}
              </select>
            )
            : (
              <>
                <span className="whitespace-nowrap" data-testid="accounts-auth-method">{CLI_AUTH_METHOD_SHORT_LABELS[method]}</span>
                <TextButton onClick={() => setChanging(true)} disabled={busy} testId="accounts-auth-method-change">Change</TextButton>
              </>
            )}
          {!parked && !blocked && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
        </FormRow>
        {dateLine && <FormRow label=""><span style={{ color: TONE_COLOUR[dateLine.tone] }} data-testid="accounts-sign-in-date">{dateLine.text}</span></FormRow>}
        {mismatch && <FormRow label=""><span style={{ color: MUTED }} data-testid="accounts-mismatch">{mismatch}</span></FormRow>}
      </>
    )
  }
  const a = item.registry
  if (!a) return null
  const provider = providerView(data.accounts, a.providerId)
  const method = provider ? signInMethodLabel(a, provider) : null
  return (
    <FormRow label={providerName} testId="accounts-layer-cli">
      {method && <span className="whitespace-nowrap">{method}</span>}
      {!blocked && canOfferSignInAgain(a) && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
      {provider && canOfferCheckSignIn(a, provider) && <TextButton onClick={() => run(() => actions.checkSignIn(key))} disabled={busy} testId="accounts-check-sign-in">Check sign-in</TextButton>}
    </FormRow>
  )
}

/** The web session the account opens its artifacts with. */
export function WebLayer({ item, data, actions, busy, run }: SignInLayersProps) {
  const key = item.account
  const profile = item.source === 'profile'
  const view = profile ? undefined : data.registry.web[key.id]
  const unread = profile && !!data.profiles.webUnread?.includes(key.id)
  const state = profile ? claudeWebState(data.profiles.web[key.id], unread, data.now) : codexWebState(view)
  const site = profile ? 'claude.ai' : 'chatgpt.com'
  return (
    <FormRow label={site} testId="accounts-layer-web">
      {state === 'unavailable'
        ? <span style={{ color: MUTED }}>{view?.unavailable}</span>
        : (
          <>
            {(state === 'none' || state === 'unread' || state === 'expired') && (
              <LineButton onClick={() => run(() => actions.webSignIn(key))} disabled={busy} testId="accounts-web-sign-in">{`Sign in to ${site}`}</LineButton>
            )}
            {profile && (state === 'none' || state === 'unread') && <span style={{ color: MUTED }}>for artifacts</span>}
            {profile && state === 'active' && <LineButton onClick={() => run(() => actions.openArtifacts(key))} disabled={busy} testId="accounts-open-artifacts">Open my artifacts</LineButton>}
            {state === 'active' && <LineButton onClick={() => run(() => actions.webSignOut(key))} disabled={busy} testId="accounts-web-sign-out">Sign out</LineButton>}
          </>
        )}
    </FormRow>
  )
}
