// An account's sign-in layers in the Accounts page's details bar:
// one row of the bar's form per layer,
// named in the label track, with its state and its actions on one line.
//  - The provider's own sign-in on this computer (the CLI's): its flow and
//    Change for a profile (with the SSO browser beside it, where there is a
//    choice), its method for a registry account, Sign in again, and Check
//    sign-in where the provider can say. A registry account also says when a
//    sign-in is running on it, how to fix this computer's own sign-in, that
//    that sign-in is being retired, what an earlier sign-in left behind, and
//    offers "This is still my account" once its provider has blocked it.
//    A profile's organisation, as Claude Code records it, is a row of its
//    own under it (not when it only repeats the email).
//  - The web session (claude.ai, chatgpt.com) that opens the account's
//    artifacts: who it is signed in as and since when, Sign in (again), Open
//    my artifacts, Sign out; while a sign-in runs, what it is doing and
//    Cancel. Main runs one claude.ai sign-in at a time, so while one runs
//    every other line's claude.ai Sign in waits. An account's own choice of
//    the in-app pane from before #439 is said, while Settings has none.
// The setup token (#500) adds a row of its own after these; the page passes
// it in (the right bar's details, bar/AccountDetails.tsx), so this file does not change for it.
import React, { useState } from 'react'
import {
  AUTH_BROWSERS, AUTH_BROWSER_LABELS, CLI_AUTH_METHODS, CLI_AUTH_METHOD_LABELS, CLI_AUTH_METHOD_SHORT_LABELS, DEFAULT_AUTH_BROWSER,
  DEFAULT_CLI_AUTH_METHOD, type AuthBrowser, type CliAuthMethod,
} from '../../../shared/account-web-session'
import {
  canOfferCheckSignIn, canOfferMakeActive, canOfferSignInAgain, externalSignInHint, externalSignInRetiring, oldSignInText, providerView, signInMethodLabel,
} from '../../stores/providerAccountsStore'
import { DIALOG_INPUT_STYLE } from '../ui/Dialog'
import { noBreakHyphens } from '../settings/accounts/accounts-ui'
import { FormRow, MUTED, TextButton } from './usage-parts'
import { LineButton, titleWhenCut } from '../rows/RowParts'
import { WaitEdge, WAIT_LATE_USER_MS } from '../ui/Waiting'
import { claudeWebState, codexWebState, endDate, shortDate, signInDateLine, type CellText, type CellTone, type LedgerItem } from './ledger'
import type { AccountKey, AccountsPageActions, AccountsPageData, ActionResult } from './model'
import {
  BEING_RETIRED, KEEP_ACCOUNT, KEEP_ACCOUNT_TITLE, OLD_SIGN_IN_LEFT, OPENS_IN_PANE, OPENS_IN_PANE_TITLE, OTHER_ACCOUNT_WORD, SIGN_IN_VIA_CLI,
  WEB_COLLECTING, WEB_COLLECTING_TITLE, WEB_OPENING, WEB_OPENING_TITLE, WEB_SIGNING_IN_TITLE, WEB_WAITING, WEB_WAITING_TITLE, otherAccountTitle,
} from './words'

/** A claude.ai sign-in in flight, by the phase main reports: a state's few
 *  words (review F3), and its whole sentence for the hover. */
export function webSignInPhaseText(phase: string): string {
  if (phase === 'awaiting-user') return WEB_WAITING
  if (phase === 'harvesting') return WEB_COLLECTING
  return WEB_OPENING
}
export function webSignInPhaseTitle(phase: string): string {
  if (phase === 'awaiting-user') return WEB_WAITING_TITLE
  if (phase === 'harvesting') return WEB_COLLECTING_TITLE
  return WEB_OPENING_TITLE
}

/** A chatgpt.com sign-in in flight (its sentence is the hover). */
export const CODEX_WEB_SIGNING_IN = WEB_WAITING

/** A claude.ai Sign in on another line while one runs (main runs one at a time). */
export const WEB_SIGN_IN_WAITS = 'Another sign-in is in progress'

/** Under a claude.ai row whose account chose the in-app pane before the
 *  choice was one for every account (#439), while Settings has none. */
export const LEGACY_PANE_NOTE = OPENS_IN_PANE

/** Who a web session is signed in as, and since when, in the page's one date
 *  grammar; an expired one says who it was. Null when no email is recorded.
 *  2.1.3-beta.32 (the approved "Accounts page" mockup v1):
 *  the row draws the email alone, and this is its tooltip. */
export function webSignedInAs(email: string | null | undefined, state: 'active' | 'expired', acquiredAt: number | undefined, now: number): string | null {
  const who = typeof email === 'string' ? email.trim() : ''
  if (!who) return null
  if (state === 'expired') return `Was signed in as ${who}`
  const since = typeof acquiredAt === 'number' && Number.isFinite(acquiredAt) && acquiredAt > 0 ? ` since ${shortDate(acquiredAt, now)}` : ''
  return `Signed in as ${who}${since}`
}

/** The organisation Claude Code records for the account, when it says more
 *  than the email does (a personal account's default, "<email>'s
 *  Organization", only repeats it). */
export function organisationShown(org: string | undefined, emails: ReadonlyArray<string | undefined>): string | null {
  const name = typeof org === 'string' ? org.trim() : ''
  if (!name) return null
  const lower = name.toLowerCase()
  return emails.some((e) => !!e && lower.includes(e.trim().toLowerCase())) ? null : name
}

/** What each SSO browser needs, beside the choice: a state in three words,
 *  the sentence its hover. */
export const AUTH_BROWSER_NOTE: Readonly<Record<AuthBrowser, string>> = {
  edge: 'No extension needed',
  chrome: 'Needs SSO extension',
}
export const AUTH_BROWSER_NOTE_TITLE: Readonly<Record<AuthBrowser, string>> = {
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
  // Signed in on another account than its label's: the state, the two
  // emails its hover (review F3).
  const mismatch = item.auth?.identityMismatch && !blocked
    ? otherAccountTitle(item.auth.accountEmail, item.auth.oauthEmail)
    : null
  const organisation = organisationShown(item.auth?.organizationName, [item.auth?.oauthEmail, item.auth?.accountEmail, item.profile?.accountEmail])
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
                  <span className="basis-full min-w-0" style={{ color: MUTED }} title={AUTH_BROWSER_NOTE_TITLE[browser]} data-testid="accounts-auth-browser-note">{noBreakHyphens(AUTH_BROWSER_NOTE[browser])}</span>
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
        {/* Not while the picker is open: the picker is the row. */}
        {!parked && !blocked && choice === null && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
        {/* An inactive account signs in once it is active (#910). */}
        {parked && choice === null && <LineButton onClick={() => run(() => actions.setActive(key, true))} disabled={busy} testId="accounts-cli-make-active">Make active</LineButton>}
      </FormRow>
      {organisation && (
        <FormRow label="Organisation" testId="accounts-organisation-row">
          <span className="min-w-0 truncate" onMouseEnter={titleWhenCut(organisation)} data-testid="accounts-organisation">{organisation}</span>
        </FormRow>
      )}
      {dateLine && <FormRow label=""><span style={{ color: TONE_COLOUR[dateLine.tone] }} data-testid="accounts-sign-in-date">{noBreakHyphens(dateLine.text)}</span></FormRow>}
      {mismatch && <NoteRow testId="accounts-mismatch" title={mismatch}>{OTHER_ACCOUNT_WORD}</NoteRow>}
    </>
  )
}

/** A quiet line under a layer: a state in a word or two, the sentence it
 *  stands for its hover; it never breaks inside "sign-in". */
function NoteRow({ children, testId, title }: { children: string; testId: string; title?: string }) {
  return <FormRow label=""><span className="min-w-0" style={{ color: MUTED }} title={title} data-testid={testId}>{noBreakHyphens(children)}</span></FormRow>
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
        {a.signingIn && <span className="relative whitespace-nowrap" style={{ color: MUTED }} data-testid="accounts-signing-in"><WaitEdge word="Signing in now" appearAfterMs={0} lateAfterMs={WAIT_LATE_USER_MS} testId="accounts-signing-in-wait" /></span>}
        {canOfferMakeActive(a) && <LineButton onClick={() => run(() => actions.setActive(key, true))} disabled={busy} testId="accounts-cli-make-active">Make active</LineButton>}
        {!blocked && canOfferSignInAgain(a) && <LineButton onClick={() => onSignInAgain(key)} disabled={busy} testId="accounts-sign-in-again">Sign in again</LineButton>}
        {provider && canOfferCheckSignIn(a, provider) && <TextButton onClick={() => run(() => actions.checkSignIn(key))} disabled={busy} testId="accounts-check-sign-in">Check sign-in</TextButton>}
        {held && manageable && <LineButton onClick={() => run(() => actions.reconcileSignIn(key))} disabled={busy} title={KEEP_ACCOUNT_TITLE} testId="accounts-reconcile">{KEEP_ACCOUNT}</LineButton>}
      </FormRow>
      {/* Review F3 (second round): a state in a word or two; the store's
          sentence, which says what to do, is its hover. */}
      {hint && <NoteRow testId="accounts-external-hint" title={hint}>{SIGN_IN_VIA_CLI}</NoteRow>}
      {retiring && (
        <FormRow label="">
          <span className="min-w-0" style={{ color: MUTED }} title={retiring} data-testid="accounts-external-retiring">{BEING_RETIRED}</span>
          <LineButton onClick={() => actions.addAccount(a.providerId)} testId="accounts-external-retiring-add">{`Add ${providerName} account`}</LineButton>
        </FormRow>
      )}
      {leftOver && <NoteRow testId="accounts-old-sign-in" title={leftOver}>{OLD_SIGN_IN_LEFT}</NoteRow>}
    </>
  )
}

/** The web session the account opens its artifacts with. */
export function WebLayer({ item, data, actions, busy, run }: SignInLayersProps) {
  const key = item.account
  const profile = item.source === 'profile'
  const view = profile ? undefined : data.registry.web[key.id]
  const unread = profile && !!data.profiles.webUnread?.includes(key.id)
  const session = profile ? data.profiles.web[key.id] : view
  const state = profile ? claudeWebState(data.profiles.web[key.id], unread, data.now) : codexWebState(view)
  const site = profile ? 'claude.ai' : 'chatgpt.com'
  // A sign-in running for this account: what it is doing, and Cancel (never
  // held back by the line's own wait, which is that sign-in).
  const run1 = profile ? data.profiles.webSignIn : null
  const inFlight = profile ? run1?.profileId === key.id : data.registry.webSigningIn === key.id
  // Main runs one claude.ai sign-in at a time: another line's waits for it.
  const waits = profile && !!run1 && run1.profileId !== key.id
  // Who the session is signed in as: its own line, so the buttons stay together.
  const signedInAs = state === 'active' || state === 'expired' ? webSignedInAs(session?.accountEmail, state, session?.acquiredAt, data.now) : null
  // An account's own pane choice from before #439, honoured until Settings
  // sets one for every account: said under the row.
  const legacyPane = profile && data.profiles.signInOpenTarget == null && data.profiles.webSignInMode?.[key.id] === 'internal-pane'
  if (inFlight) {
    return (
      <FormRow label={site} testId="accounts-layer-web">
        <span className="min-w-0" role="status" title={profile ? webSignInPhaseTitle(run1!.phase) : WEB_SIGNING_IN_TITLE} data-testid="accounts-web-signing-in">{profile ? webSignInPhaseText(run1!.phase) : CODEX_WEB_SIGNING_IN}</span>
        <LineButton onClick={() => actions.webCancel(key)} testId="accounts-web-cancel">Cancel</LineButton>
        {/* Main's own words: data (D57), one cut line, whole in its hover. */}
        {run1?.notice && <span className="basis-full min-w-0 truncate" style={{ color: MUTED }} title={run1.notice} data-reason="" data-testid="accounts-web-notice">{run1.notice}</span>}
      </FormRow>
    )
  }
  const title = waits ? WEB_SIGN_IN_WAITS : undefined
  const signIn = (label: string, testId: string, quiet = false) => quiet
    ? <TextButton onClick={() => run(() => actions.webSignIn(key))} disabled={busy || waits} title={title} testId={testId}>{label}</TextButton>
    : <LineButton onClick={() => run(() => actions.webSignIn(key))} disabled={busy || waits} title={title} testId={testId}>{label}</LineButton>
  const signOut = <LineButton onClick={() => run(() => actions.webSignOut(key))} disabled={busy} testId="accounts-web-sign-out">Sign out</LineButton>
  return (
    <>
    <FormRow label={site} testId="accounts-layer-web">
      {/* The email, in the row's own colour while signed in; an expired one,
          quieter. Who and since when is its tooltip. */}
      {signedInAs && <span className="basis-full min-w-0 truncate" style={state === 'expired' ? { color: MUTED } : undefined} title={signedInAs} data-testid="accounts-web-email">{session?.accountEmail?.trim()}</span>}
      {state === 'unavailable'
        ? (
          // A record store a newer version of the app wrote: no sign-in here,
          // and Sign out still clears it.
          <>
            {/* Main's reason: data (D57), one cut line, whole in its hover. */}
            <span className="min-w-0 truncate" style={{ color: MUTED }} title={session?.unavailable} data-reason="" data-testid="accounts-web-unavailable">{session?.unavailable}</span>
            {signOut}
          </>
        )
        : (
          <>
            {(state === 'none' || state === 'unread' || state === 'expired') && signIn(`Sign in to ${site}`, 'accounts-web-sign-in')}
            {profile && (state === 'none' || state === 'unread') && <span style={{ color: MUTED }}>for artifacts</span>}
            {profile && state === 'active' && <LineButton onClick={() => run(() => actions.openArtifacts(key))} disabled={busy} testId="accounts-open-artifacts">Open my artifacts</LineButton>}
            {(state === 'active' || state === 'expired') && signOut}
            {state === 'active' && signIn(`Sign in to ${site} again`, 'accounts-web-sign-in-again', true)}
          </>
        )}
    </FormRow>
    {legacyPane && <NoteRow testId="accounts-web-legacy-pane" title={OPENS_IN_PANE_TITLE}>{LEGACY_PANE_NOTE}</NoteRow>}
    </>
  )
}
