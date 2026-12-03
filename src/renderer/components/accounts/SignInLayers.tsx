// An open line's sign-in layers on the Accounts page
// (nubbymong/aicc_planning#499): one row of the open part's form per layer,
// named in the label track, with its state and its actions on one line.
//  - The provider's own sign-in on this computer (the CLI's): its flow and
//    Change for a profile (with the SSO browser beside it, where there is a
//    choice), its method for a registry account, Sign in again, and Check
//    sign-in where the provider can say. A registry account also says when a
//    sign-in is running on it, how to fix this computer's own sign-in, that
//    that sign-in is being retired, what an earlier sign-in left behind, and
//    offers "This is still my account" once its provider has blocked it.
//  - The web session (claude.ai, chatgpt.com) that opens the account's
//    artifacts: Sign in (again), Open my artifacts, Sign out; while a sign-in
//    runs, what it is doing and Cancel.
// The setup token (#500) adds a row of its own after these; the page passes
// it in (OpenPart's `tokenRow`), so this file does not change for it.
import React, { useState } from 'react'
import {
  AUTH_BROWSERS, AUTH_BROWSER_LABELS, CLI_AUTH_METHODS, CLI_AUTH_METHOD_LABELS, CLI_AUTH_METHOD_SHORT_LABELS, DEFAULT_AUTH_BROWSER,
  DEFAULT_CLI_AUTH_METHOD, type AuthBrowser, type CliAuthMethod,
} from '../../../shared/account-web-session'
import {
  canOfferCheckSignIn, canOfferSignInAgain, externalSignInHint, externalSignInRetiring, oldSignInText, providerView, signInMethodLabel,
} from '../../stores/providerAccountsStore'
import { DIALOG_INPUT_STYLE } from '../ui/Dialog'
import { FormRow, LineButton, MUTED, TextButton } from './usage-parts'
import { claudeWebState, codexWebState, endDate, signInDateLine, type CellText, type CellTone, type LedgerItem } from './ledger'
import type { AccountKey, AccountsPageActions, AccountsPageData, ActionResult } from './model'

/** A claude.ai sign-in in flight, in words, by the phase main reports. */
export function webSignInPhaseText(phase: string): string {
  if (phase === 'awaiting-user') return 'Waiting for you to finish signing in, in the sign-in window that just opened…'
  if (phase === 'harvesting') return 'Signed in. Collecting the session…'
  return 'Opening the sign-in window…'
}

/** A chatgpt.com sign-in in flight. */
export const CODEX_WEB_SIGNING_IN = 'Finish the sign-in in its window. It closes by itself once you are signed in.'

/** What each SSO browser needs, beside the choice. */
export const AUTH_BROWSER_NOTE: Readonly<Record<AuthBrowser, string>> = {
  edge: 'Handles SSO without an extension',
  chrome: 'Needs your policy’s SSO extension',
}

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

const SELECT_CLASS = 'relative z-[1] max-w-full h-6 px-1 rounded-[6px] border text-[12px] focus-ring-strong'

/** The provider's own sign-in on this computer. */
export function CliLayer(props: SignInLayersProps) {
  return props.item.source === 'profile' ? <ProfileCliLayer {...props} /> : <RegistryCliLayer {...props} />
}

/** A profile's sign-in: its flow, Change, and Sign in again. The SSO
 *  browser is chosen beside the flow, only where this computer has more than
 *  one to choose from (asked when an SSO account's picker opens). */
function ProfileCliLayer({ item, data, actions, providerName, signIn, blocked, parked, busy, onSignInAgain, run }: SignInLayersProps) {
  // The picker's flow while it is open; null while it is closed.
  const [choice, setChoice] = useState<CliAuthMethod | null>(null)
  const [browsers, setBrowsers] = useState<readonly AuthBrowser[] | null>(null)
  const now = data.now
  const key = item.account
  const method: CliAuthMethod = data.profiles.cliAuthMethod[key.id] ?? DEFAULT_CLI_AUTH_METHOD
  const browser: AuthBrowser = data.profiles.authBrowser?.[key.id] ?? DEFAULT_AUTH_BROWSER
  const askBrowsers = () => {
    if (browsers !== null) return
    void actions.detectBrowsers(key.id).then((b) => setBrowsers(b), () => setBrowsers([]))
  }
  const open = () => {
    setChoice(method)
    if (method === 'sso') askBrowsers()
  }
  const browserChoice = choice === 'sso' && (browsers?.length ?? 0) > 1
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
        {choice !== null
          ? (
            // One picker: the flow, and with SSO the browser beside it. It
            // closes when focus leaves it, or on Escape.
            <span
              className="inline-flex flex-wrap items-center gap-2 min-w-0"
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setChoice(null) }}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setChoice(null) } }}
              data-testid="accounts-auth-picker"
            >
              <select
                value={choice}
                autoFocus
                onChange={(e) => {
                  const m = e.target.value as CliAuthMethod
                  run(() => actions.setAuthMethod(key.id, m))
                  if (m === 'sso') { setChoice(m); askBrowsers() } else setChoice(null)
                }}
                aria-label="Sign-in flow"
                className={SELECT_CLASS}
                style={DIALOG_INPUT_STYLE}
                data-testid="accounts-auth-method-select"
              >
                {CLI_AUTH_METHODS.map((m) => <option key={m} value={m}>{CLI_AUTH_METHOD_LABELS[m]}</option>)}
              </select>
              {browserChoice && (
                <>
                  <select
                    value={browser}
                    onChange={(e) => { const b = e.target.value as AuthBrowser; setChoice(null); run(() => actions.setAuthBrowser(key.id, b)) }}
                    aria-label="Sign-in browser"
                    className={SELECT_CLASS}
                    style={DIALOG_INPUT_STYLE}
                    data-testid="accounts-auth-browser-select"
                  >
                    {AUTH_BROWSERS.map((b) => <option key={b} value={b}>{AUTH_BROWSER_LABELS[b]}</option>)}
                  </select>
                  <span style={{ color: MUTED }} data-testid="accounts-auth-browser-note">{AUTH_BROWSER_NOTE[browser]}</span>
                </>
              )}
            </span>
          )
          : (
            <>
              <span className="whitespace-nowrap" data-testid="accounts-auth-method">{CLI_AUTH_METHOD_SHORT_LABELS[method]}</span>
              <TextButton onClick={open} disabled={busy} testId="accounts-auth-method-change">Change</TextButton>
            </>
          )}
        {!parked && !blocked && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
      </FormRow>
      {dateLine && <FormRow label=""><span style={{ color: TONE_COLOUR[dateLine.tone] }} data-testid="accounts-sign-in-date">{dateLine.text}</span></FormRow>}
      {mismatch && <FormRow label=""><span style={{ color: MUTED }} data-testid="accounts-mismatch">{mismatch}</span></FormRow>}
    </>
  )
}

/** A quiet line under a layer. */
function NoteRow({ children, testId }: { children: React.ReactNode; testId: string }) {
  return <FormRow label=""><span className="min-w-0" style={{ color: MUTED }} data-testid={testId}>{children}</span></FormRow>
}

/** A registry account's sign-in, with what its Settings row said of it. */
function RegistryCliLayer({ item, data, actions, providerName, blocked, busy, onSignInAgain, run }: SignInLayersProps) {
  const key = item.account
  const a = item.registry
  if (!a) return null
  const provider = providerView(data.accounts, a.providerId)
  const manageable = !!provider?.enabled
  const method = provider ? signInMethodLabel(a, provider) : null
  // Its provider blocked it (a sign-in it could not match to the account).
  const held = a.operationalState === 'blocked'
  const hint = manageable && provider ? externalSignInHint(a, provider) : null
  const retiring = a.external && manageable && provider ? externalSignInRetiring(provider, a) : null
  const leftOver = a.oldSignInLeft && !held && manageable ? oldSignInText(a.oldSignInLeft, providerName) : null
  return (
    <>
      <FormRow label={providerName} testId="accounts-layer-cli">
        {method && <span className="whitespace-nowrap">{method}</span>}
        {a.signingIn && <span className="whitespace-nowrap" style={{ color: MUTED }} data-testid="accounts-signing-in">Signing in now</span>}
        {!blocked && canOfferSignInAgain(a) && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
        {provider && canOfferCheckSignIn(a, provider) && <TextButton onClick={() => run(() => actions.checkSignIn(key))} disabled={busy} testId="accounts-check-sign-in">Check sign-in</TextButton>}
        {held && manageable && <LineButton onClick={() => run(() => actions.reconcileSignIn(key))} disabled={busy} testId="accounts-reconcile">This is still my account</LineButton>}
      </FormRow>
      {hint && <NoteRow testId="accounts-external-hint">{hint}</NoteRow>}
      {retiring && (
        <FormRow label="">
          <span className="min-w-0" style={{ color: MUTED }} data-testid="accounts-external-retiring">{retiring}</span>
          <LineButton onClick={() => actions.addAccount(a.providerId)} testId="accounts-external-retiring-add">{`Add ${providerName} account`}</LineButton>
        </FormRow>
      )}
      {leftOver && <NoteRow testId="accounts-old-sign-in">{leftOver}</NoteRow>}
    </>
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
  // A sign-in running for this account: what it is doing, and Cancel (never
  // held back by the line's own wait, which is that sign-in).
  const run1 = profile ? data.profiles.webSignIn : null
  const inFlight = profile ? run1?.profileId === key.id : data.registry.webSigningIn === key.id
  if (inFlight) {
    return (
      <FormRow label={site} testId="accounts-layer-web">
        <span className="min-w-0" role="status" data-testid="accounts-web-signing-in">{profile ? webSignInPhaseText(run1!.phase) : CODEX_WEB_SIGNING_IN}</span>
        <LineButton onClick={() => actions.webCancel(key)} testId="accounts-web-cancel">Cancel</LineButton>
        {run1?.notice && <span className="basis-full min-w-0" style={{ color: MUTED }} data-testid="accounts-web-notice">{run1.notice}</span>}
      </FormRow>
    )
  }
  const signIn = (label: string, testId: string, quiet = false) => quiet
    ? <TextButton onClick={() => run(() => actions.webSignIn(key))} disabled={busy} testId={testId}>{label}</TextButton>
    : <LineButton onClick={() => run(() => actions.webSignIn(key))} disabled={busy} testId={testId}>{label}</LineButton>
  const signOut = <LineButton onClick={() => run(() => actions.webSignOut(key))} disabled={busy} testId="accounts-web-sign-out">Sign out</LineButton>
  return (
    <FormRow label={site} testId="accounts-layer-web">
      {state === 'unavailable'
        ? (
          // A record store a newer version of the app wrote: no sign-in here,
          // and Sign out still clears it.
          <>
            <span className="min-w-0" style={{ color: MUTED }}>{view?.unavailable}</span>
            {signOut}
          </>
        )
        : (
          <>
            {(state === 'none' || state === 'unread' || state === 'expired') && signIn(`Sign in to ${site}`, 'accounts-web-sign-in')}
            {profile && (state === 'none' || state === 'unread') && <span style={{ color: MUTED }}>for artifacts</span>}
            {profile && state === 'active' && <LineButton onClick={() => run(() => actions.openArtifacts(key))} disabled={busy} testId="accounts-open-artifacts">Open my artifacts</LineButton>}
            {(state === 'active' || state === 'expired') && signOut}
            {state === 'active' && signIn('Sign in again', 'accounts-web-sign-in-again', true)}
          </>
        )}
    </FormRow>
  )
}
