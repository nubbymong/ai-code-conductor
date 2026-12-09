// The right bar's details mode (2.1.3-beta.31, nubbymong/aicc_planning#534,
// point 6; 2.1.3-beta.32, the approved "Accounts page" mockup v1): it opens
// on a card's click. Name (renamed in place), colour (swatches named by
// their hue), email, plan, roles, the Active switch; the weekly curve with
// its reset marked, and every window the account reports (dot, "N% used",
// hours to its reset; the exact time in the tooltip) under "Live · N ago"
// or "Last reading N ago"; sign-in and web session with their actions (the
// SignInLayers rows) and the Machines row (#540: the machines it is signed
// in on, and Sign in on another machine); the sessions running on it with
// their machine and "Go to tab", and, for a Claude Code account whose
// newest launch was refused or started with something unchecked, one line
// that says so, with What to do (AccountIsolationNotice); the Throwaway tick
// with its day. The "..." in its head keeps the rare actions the ledger
// line's menu had. A change here shows on the card at once (the page
// applies it before main answers: onEdited). No sentence anywhere (planning
// #565): a state and one to three words of action.
//
// Everything the old ledger's open line held stays (the owner's rule: a redesign moves an
// ability, it never drops one): the accounts linked with it, why it cannot run
// code reviews, a change's answer (a refusal names the tabs holding the
// account, each with Go to), Check sign-in's answer until the account's record
// moves on, how other machines sign in to it, and the two slots the setup
// token (#500) and Lend (#443) fill. The identity editor (its group, and the
// accounts linked to it with Unlink and Link another account) opens from the
// "Linked with" row; the name and colour are edited in place.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AccountUsagePoint } from '../../../../shared/account-types'
import type { AccountLifecycle, AccountsSnapshot, KnownAuthState, OperationalState } from '../../../../shared/providers'
import { IDENTITY_COLOR_KEYS, resolveIdentityColor, type IdentityColorKey } from '../../../../shared/identity-colors'
import { swatchWords } from '../../../../shared/identity-hue-names'
import {
  canOfferArchive, canOfferMakeActive, canOfferMakeInactive, canOfferMakeReviewer, identityOf, providerView,
} from '../../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../../provider-names'
import { DateField } from '../../DateField'
import { RightBarSection } from '../../RightBar'
import { AccountIsolationNotice } from '../../settings/AccountIsolationNotice'
import { noBreakHyphens } from '../../settings/accounts/accounts-ui'
import { IDENTITY_SHARED_TITLE, IdentityEditor } from '../../settings/accounts/IdentityEditor'
import { ProviderMark } from '../../sidebar/Badges'
import { LineButton } from '../../rows/RowParts'
import type { MenuItem } from '../../ui/RowMenu'
import { SignInDot } from '../AccountCard'
import { ExternalAckDialog, type ExternalAck } from '../ExternalAckDialog'
import { FORM_LABEL_TRACK } from '../layout'
import { signedInHere, signInCellOf, webCellOf, type LedgerItem } from '../ledger'
import { accountMachines } from '../machineRows'
import type { AccountsPageActions, AccountsPageData, ActionResult, HoldingTab, MachineRefusal } from '../model'
import { CliLayer, TONE_COLOUR, WebLayer, type SignInLayersProps } from '../SignInLayers'
import { FormRow, MUTED, PlanPill } from '../usage-parts'
import { UsageCell, usageAside, usageMoreRows } from '../UsageCell'
import {
  ALWAYS_ACTIVE, CANNOT_REVIEW, DID_NOT_WORK, DROPS_TO_FREE, DROPS_TO_FREE_LABEL, IN_USE_BY, inUseTitle, NAME_PLACEHOLDER, NONE, removeAsk, THROWAWAY_ACCOUNT,
  THIS_COMPUTER,
} from '../words'
import { MachinesRow } from './MachinesRow'

/** What the bar changed, for the line to show before main answers. */
export interface LineEdit {
  name?: string
  colourKey?: IdentityColorKey
  throwaway?: boolean
  /** With `throwaway`: its day, or null for none entered. */
  throwawayUntil?: string | null
}

/** A change's answer, shown in the section whose control made it. */
export interface LineMessage {
  text: string
  /** The whole sentence, as the line's hover, where `text` is a state's
   *  few words (review F3). */
  title?: string
  /** A refusal or failure (red), or a quiet answer (a check's result). */
  tone: 'danger' | 'muted'
  where: 'account' | 'sign-in'
  /** A change refused while tabs use the account: each, with Go to. */
  sessions?: readonly HoldingTab[]
  /** What else holds it that this window cannot name. */
  more?: number
  /** Main's own words, said after the tabs. */
  detail?: string
  /** Check sign-in's answer, and the account's record when it landed: the
   *  note goes once the record moves on from it. */
  checked?: { answer: KnownAuthState; authState: KnownAuthState; operationalState: OperationalState; lifecycle: AccountLifecycle }
}

/** Slots, so the setup token (#500) and Lend (#443) only add: a row in the
 *  Sign-in section, and a control beside its Machines count. */
export interface AccountDetailsSlots {
  tokenRow?: (item: LedgerItem) => React.ReactNode
  otherMachinesControl?: (item: LedgerItem) => React.ReactNode
}

/** The weekly window's readings over the last 8 days, as a curve, each
 *  reset marked with a tick; nothing while none is kept (no sentence in
 *  its place, planning #565). */
export function WeeklyCurve({ points, now }: { points: readonly AccountUsagePoint[]; now: number }) {
  const W = 320
  const H = 56
  const span = 8 * 86_400_000
  const from = now - span
  const shown = points.filter((p) => p.at >= from && p.at <= now && Number.isFinite(p.percent))
  if (shown.length === 0) return null
  const x = (t: number) => ((t - from) / span) * W
  const y = (p: number) => H - (Math.max(0, Math.min(100, p)) / 100) * H
  const path = shown.map((p, i) => `${i === 0 || p.reset ? 'M' : 'L'}${x(p.at).toFixed(1)},${y(p.percent).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full" style={{ height: H }} role="img" aria-label="The weekly window over the last 8 days" data-testid="accounts-weekly-curve">
      <line x1={0} y1={H - 0.5} x2={W} y2={H - 0.5} stroke="var(--border-subtle)" strokeWidth={1} />
      <path d={path} fill="none" stroke="var(--text-secondary)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {shown.filter((p) => p.reset).map((p) => (
        <line key={p.at} x1={x(p.at)} y1={0} x2={x(p.at)} y2={H} stroke="var(--color-blue)" strokeWidth={1} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" data-testid="accounts-weekly-reset" />
      ))}
    </svg>
  )
}

function Switch({ on, onChange, disabled, label, testId }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; label: string; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative inline-block w-7 h-4 rounded-full shrink-0 focus-ring disabled:opacity-40 transition-colors"
      style={{ background: on ? 'var(--brand)' : 'var(--border-strong)' }}
      data-testid={testId}
    >
      <span className="absolute top-0.5 w-3 h-3 rounded-full transition-all" style={{ left: on ? 14 : 2, background: 'var(--surface-stage)' }} />
    </button>
  )
}

/** A change's answer. A refusal for the tabs that use the account names
 *  each, with Go to, and "and N more" for what this window cannot name. */
function MessageLine({ message, onGoTo }: { message: LineMessage; onGoTo: (sessionId: string) => void }) {
  const colour = message.tone === 'danger' ? TONE_COLOUR.danger : MUTED
  return (
    <div
      role={message.tone === 'danger' ? 'alert' : 'status'}
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 py-1 text-[12px] leading-5"
      data-testid="accounts-row-message"
    >
      <span className="basis-full min-w-0 truncate" style={{ color: colour }} title={message.title ?? message.text} data-testid="accounts-row-message-text">{noBreakHyphens(message.text)}</span>
      {message.sessions?.map((s) => (
        <LineButton key={s.id} onClick={() => onGoTo(s.id)} testId={`accounts-go-to-${s.id}`}>{`Go to ${s.title}`}</LineButton>
      ))}
      {!!message.more && <span style={{ color: colour }} data-testid="accounts-row-message-more">{`and ${message.more} more`}</span>}
      {/* Main's own words: data (D57), one cut line, whole in its hover. */}
      {message.detail && <span className="basis-full min-w-0 truncate" style={{ color: colour }} title={message.detail} data-reason="" data-testid="accounts-row-message-detail">{noBreakHyphens(message.detail)}</span>}
    </div>
  )
}

/** What may be done to an account from the page, by one rule for the
 *  details bar and the line menu, so the menu never offers what the bar
 *  (and main) would refuse. A registry account is named through its
 *  identity, so until it has one there is nothing to rename; a profile is
 *  renamed as its mirrored account, or as itself. Make inactive and Make
 *  active are the Settings rows' rules (canOfferMakeInactive: never the
 *  provider default while another account of it is active; canOfferMakeActive:
 *  never a blocked account), and never for the primary profile. */
export function accountAbilities(item: LedgerItem, snapshot: AccountsSnapshot | null): { editable: boolean; canMakeActive: boolean; canMakeInactive: boolean } {
  const profile = item.source === 'profile'
  const identity = item.registry ? identityOf(snapshot, item.registry) : undefined
  return {
    editable: profile || !!identity,
    canMakeActive: profile ? !item.active : !!item.registry && canOfferMakeActive(item.registry),
    canMakeInactive: profile ? item.active && !item.primary : !!item.registry && canOfferMakeInactive(snapshot, item.registry),
  }
}

export interface AccountDetailsProps {
  item: LedgerItem
  data: AccountsPageData
  now: number
  theme: 'dark' | 'light'
  actions: AccountsPageActions
  nameOf: (profileId: string) => string | undefined
  /** The rare actions, for the "..." in the bar's head (AccountsPage draws
   *  the one RightBar and its head): reported after every render, so a
   *  choice there runs this body's latest action. */
  onMenuItems: (items: MenuItem[]) => void
  /** A change made here, for the line to show at once; undefined clears it. */
  onEdited: (key: string, edit: LineEdit | undefined) => void
  /** Changes each time Rename is chosen from the line's menu: the name field takes focus, its text selected. */
  focusName?: number
  slots?: AccountDetailsSlots
}

export function AccountDetails({ item, data, now, theme, actions, nameOf, onMenuItems, onEdited, focusName, slots }: AccountDetailsProps) {
  const key = item.account
  const snapshot = data.accounts
  const profile = item.source === 'profile'
  const state = item.entry.state
  const parked = state === 'parked'
  const blocked = state === 'sign-in'
  const providerName = providerView(snapshot, item.providerId)?.displayName ?? PROVIDER_NAMES[item.providerId]
  const [name, setName] = useState(item.name)
  const committed = useRef(item.name)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focusName) { nameRef.current?.focus(); nameRef.current?.select() } }, [focusName])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<LineMessage | null>(null)
  const [ack, setAck] = useState<ExternalAck | null>(null)
  const [editing, setEditing] = useState(false)
  const anchor = useRef<HTMLSpanElement>(null)
  // The account as it is drawn now: an answer that lands later reads its
  // record as it is then, not as it was when its button was pressed.
  const itemNow = useRef(item)
  itemNow.current = item

  // Another account opened in the same bar: its own name, no old message.
  useEffect(() => { setName(item.name); committed.current = item.name; setMessage(null); setEditing(false) }, [item.key]) // eslint-disable-line react-hooks/exhaustive-deps
  // A name that changes elsewhere (main's answer, another window) while the
  // field is not being edited.
  useEffect(() => { if (document.activeElement !== nameRef.current) { setName(item.name); committed.current = item.name } }, [item.name])

  // Check sign-in's answer goes once the account's record moves on from it,
  // as its Settings row's did: a block, a lifecycle change, or a sign-in state
  // that changes to anything but the answer. The answer can land before the
  // record that holds it, so the record catching up to the answer keeps it.
  const authNow = item.registry?.lastKnownAuthState
  const opNow = item.registry?.operationalState
  const lifeNow = item.registry?.lifecycle
  useEffect(() => {
    setMessage((m) => {
      const c = m?.checked
      if (!m || !c) return m
      if (opNow !== c.operationalState || lifeNow !== c.lifecycle) return null
      if (authNow === c.authState) return m
      return authNow === c.answer ? { ...m, checked: { ...c, authState: authNow } } : null
    })
  }, [authNow, opNow, lifeNow])

  /** Show a change's answer, in the section whose control made it. A refusal
   *  for the tabs holding the account names each, with Go to, and how many
   *  more hold it; main's own words stay beside them when they say more. */
  const show = (r: ActionResult, where: LineMessage['where'], verb?: string) => {
    if (r.ok) {
      const reg = itemNow.current.registry
      const checked = r.checked && reg
        ? { checked: { answer: r.checked, authState: reg.lastKnownAuthState, operationalState: reg.operationalState, lifecycle: reg.lifecycle } }
        : {}
      setMessage(r.note ? { text: r.note, ...(r.title ? { title: r.title } : {}), tone: 'muted', where, ...checked } : null)
      return
    }
    if (verb && r.sessions?.length) {
      setMessage({ text: IN_USE_BY, title: inUseTitle(item.name, verb), tone: 'danger', where, sessions: r.sessions, ...(r.more ? { more: r.more } : {}), ...(r.messageToo ? { detail: r.message } : {}) })
    } else setMessage({ text: r.message, tone: 'danger', where })
  }
  const run = (where: LineMessage['where'], verb?: string) => (op: () => Promise<ActionResult>) => {
    setBusy(true)
    setMessage(null)
    void op().then((r) => show(r, where, verb), () => show({ ok: false, message: DID_NOT_WORK }, where)).finally(() => setBusy(false))
  }
  /** A name, colour or throwaway change: on the line at once, undone when
   *  refused (`undo`: what else goes back with it). */
  const edit = (patch: LineEdit, op: () => Promise<string | null>, undo?: () => void) => {
    onEdited(item.key, patch)
    setMessage(null)
    const refused = (text: string) => { onEdited(item.key, undefined); undo?.(); setMessage({ text, tone: 'danger', where: 'account' }) }
    void op().then((why) => { if (why) refused(why) }, () => refused(DID_NOT_WORK))
  }

  // A registry account is named through its identity: until it has one there
  // is nothing to rename (and it is never renamed as a profile). A Claude
  // Code profile is renamed as its mirrored account, or as itself until that
  // account has an identity (the actions decide which).
  const identity = item.registry ? identityOf(snapshot, item.registry) : undefined
  const { editable, canMakeActive, canMakeInactive } = accountAbilities(item, snapshot)
  // A colour is the identity's, or, for a profile with no identity yet, keyed
  // by its email: a profile whose setup did not finish is named, never coloured.
  const colourable = editable && (!profile || !!identity || !!item.profile?.accountEmail)
  // The identity editor: a registry account's, or a profile's mirrored one
  // once it has an identity.
  const identityEditable = !!item.registry && (!profile || !!identity)
  const commitName = () => {
    if (!editable) return
    const next = name.trim()
    const was = committed.current
    if (!next || next === was.trim()) { if (!next) setName(was); return }
    committed.current = next
    // Refused: the field goes back with the line (unless it has been changed
    // since), so the two agree and the same name can be tried again.
    edit({ name: next }, () => actions.rename(key, next), () => {
      if (committed.current === next) committed.current = was
      setName((cur) => (cur.trim() === next ? was : cur))
    })
  }
  const pickColour = (k: IdentityColorKey) => {
    if (!colourable || k === item.colourKey) return
    edit({ colourKey: k }, () => actions.recolour(key, k))
  }
  const setThrowaway = (on: boolean, until?: string) => {
    edit({ throwaway: on, throwawayUntil: on ? (until ?? null) : null }, () => actions.setThrowaway(key, on, on ? until : undefined))
  }

  const active = item.active
  const setActive = (next: boolean) => run('account', next ? undefined : 'made inactive')(() => actions.setActive(key, next))

  // The rare actions, in the "..." of the bar's head: what the old ledger
  // line's "..." had.
  const items: MenuItem[] = []
  if (profile) {
    if (!parked && state !== 'sign-in' && state !== 'off') {
      items.push({ key: 'sign-in-now', label: 'Sign in again now', onSelect: () => actions.signInAgain(key) })
    }
    if (item.registry && canOfferMakeReviewer(snapshot, item.registry)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => run('account')(() => actions.makeReviewer(key)) })
    if (!item.primary) {
      items.push({
        key: 'remove',
        label: 'Remove',
        separated: items.length > 0,
        onSelect: () => {
          if (!window.confirm(removeAsk(item.name))) return
          run('account', 'removed')(() => actions.remove(key))
        },
      })
    }
  } else if (item.registry) {
    const a = item.registry
    if (a.lifecycle === 'active' && a.operationalState !== 'blocked' && !a.isProviderDefault) items.push({ key: 'make-default', label: 'Make default', onSelect: () => run('account')(() => actions.makeDefault(key)) })
    if (canOfferMakeReviewer(snapshot, a)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => run('account')(() => actions.makeReviewer(key)) })
    const signOutOffered = a.lastKnownAuthState !== 'signed-out' && !!providerView(snapshot, a.providerId)?.logout.enabled
    if (signOutOffered && !a.external) items.push({ key: 'sign-out', label: `Sign out of ${providerName}`, onSelect: () => run('sign-in')(() => actions.signOut(key)) })
    if (canOfferArchive(a)) {
      items.push({ key: 'archive', label: 'Archive', separated: items.length > 0, onSelect: () => { if (a.external) setAck('archive'); else run('account', 'archived')(() => actions.remove(key)) } })
    }
    if (signOutOffered && a.external) items.push({ key: 'sign-out', label: `Sign ${providerName} out on this computer...`, separated: items.length > 0, onSelect: () => setAck('logout') })
  }
  useLayoutEffect(() => { onMenuItems(items) })
  const confirmAck = () => {
    const kind = ack
    setAck(null)
    if (kind === 'logout') run('sign-in')(() => actions.signOut(key, true))
    else if (kind === 'archive') run('account', 'archived')(() => actions.remove(key, true))
  }

  const ackProvider = item.registry ? providerView(snapshot, item.providerId) : undefined
  const signIn = signInCellOf(item, now, nameOf)
  const web = webCellOf(item, data, now)
  const layerProps: SignInLayersProps = {
    item, data, actions, providerName, signIn, blocked, parked, busy, onSignInAgain: (k) => { setMessage(null); actions.signInAgain(k) }, run: run('sign-in'),
  }
  const usageProps = { item, now, reading: !!data.reading, nameOf, onSignInAgain: actions.signInAgain }
  const aside = usageAside(usageProps)
  // #540, D37, D54: the machines it is signed in on or used on, and the
  // machines it may be signed in on from here. This computer counts while
  // the account is signed in here as itself (ledger.ts signedInHere).
  const machines = accountMachines({
    providerId: item.providerId,
    accountId: item.account.id,
    sessions: item.sessions,
    here: { signedIn: signedInHere(item, now), words: signIn.text },
    data: data.machines,
  })
  const [machineNotice, setMachineNotice] = useState<MachineRefusal | null>(null)
  useEffect(() => { setMachineNotice(null) }, [item.key])
  const email = item.email || item.profile?.accountEmail || null
  // The identity editor's button: its group, and the accounts linked to it.
  const identityButton = (
    <span ref={anchor} className="inline-flex ml-auto shrink-0">
      <LineButton onClick={() => setEditing((e) => !e)} testId="accounts-edit-identity" title={item.registry ? IDENTITY_SHARED_TITLE : undefined}>Group and links</LineButton>
    </span>
  )
  // Checking a sign-in leaves a note only while the account is usable.
  const shown = message?.checked && item.registry?.operationalState === 'blocked' ? null : message

  return (
    <>
      <RightBarSection testId="accounts-bar-account">
        {!editable && (
          <FormRow label="Name" testId="accounts-bar-name-row">
            <span className="truncate min-w-0" style={{ color: 'var(--text-primary)' }} data-testid="accounts-bar-name-text">{item.name}</span>
          </FormRow>
        )}
        {editable && <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Name</span>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            // A default name is ready to be replaced: focusing the field
            // selects it, so typing takes its place.
            onFocus={(e) => { if (item.nameIsDefault) e.currentTarget.select() }}
            onBlur={commitName}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitName() } }}
            maxLength={120}
            placeholder={NAME_PLACEHOLDER}
            className="w-full h-7 px-2 rounded-[6px] border text-[12.5px] focus-ring-strong"
            style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            data-testid="accounts-bar-name"
          />
        </label>}
        {colourable && <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center mt-2`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Colour</span>
          <div className="flex flex-wrap gap-2.5 py-1" role="group" aria-label="Colour">
            {IDENTITY_COLOR_KEYS.map((k) => {
              const hex = resolveIdentityColor(k, theme)
              const current = k === item.colourKey
              const words = swatchWords(k, { current })
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={current}
                  aria-label={words.label}
                  title={words.title}
                  onClick={() => pickColour(k)}
                  className="w-4 h-4 rounded-full focus-ring-strong-outset"
                  style={{ backgroundColor: hex, boxShadow: current ? `0 0 0 2px var(--surface-panel), 0 0 0 4px ${hex}` : undefined }}
                  data-testid={`accounts-bar-colour-${k}`}
                />
              )
            })}
          </div>
        </div>}
        <div className="flex flex-col mt-1">
          {email && <FormRow label="Email" testId="accounts-bar-email"><span className="truncate min-w-0">{email}</span></FormRow>}
          {item.plan && <FormRow label="Plan" testId="accounts-bar-plan"><PlanPill>{item.plan}</PlanPill></FormRow>}
          {item.roles.length > 0 && <FormRow label="Roles" testId="accounts-bar-roles"><span data-testid="accounts-roles">{item.roles.join(' · ')}</span></FormRow>}
          <FormRow label="Active" testId="accounts-bar-active-row">
            <Switch
              on={active}
              onChange={setActive}
              disabled={busy || item.primary || (active ? !canMakeInactive : !canMakeActive)}
              label={active ? 'Active: may be picked for sessions' : 'Inactive: not picked for sessions'}
              testId="accounts-bar-active"
            />
            <span style={{ color: MUTED }} data-testid="accounts-bar-active-state">{item.primary ? ALWAYS_ACTIVE : active ? 'Active' : 'Inactive'}</span>
          </FormRow>
          {item.linked.length === 0 && identityEditable && (
            <FormRow label="Links" testId="accounts-identity-row">
              <span style={{ color: MUTED }}>{NONE}</span>
              {identityButton}
            </FormRow>
          )}
          {item.linked.length > 0 && (
            <FormRow label="Linked with" testId="accounts-linked-row">
              {item.linked.map((l, i) => (
                <span key={`${l.providerId}-${i}`} className="inline-flex items-center gap-1.5 min-w-0" data-testid="accounts-linked">
                  <ProviderMark providerId={l.providerId} size={12} mono title={l.providerName} />
                  <span className="truncate" title={`Linked with ${l.providerName}: ${l.label}`}>{`${l.providerName}: ${l.label}`}</span>
                </span>
              ))}
              {identityEditable && identityButton}
            </FormRow>
          )}
          {item.reviews && (
            <FormRow label="Reviews" testId="accounts-reviews-row">
              {/* Review F3 (second round): the state in three words (the
                  Feature Guide's own); why is its hover. */}
              <span className="min-w-0" style={{ color: MUTED }} title={item.reviews} data-testid="accounts-reviews">{CANNOT_REVIEW}</span>
            </FormRow>
          )}
        </div>
        {shown?.where === 'account' && <MessageLine message={shown} onGoTo={actions.goToSession} />}
      </RightBarSection>

      <RightBarSection heading="Usage" aside={aside ? <span title={aside.title || undefined} data-testid="accounts-usage-read" data-live={aside.live ? 'true' : 'false'}>{aside.text}</span> : undefined} testId="accounts-bar-usage">
        <WeeklyCurve points={item.history?.weekly ?? []} now={now} />
        <div className="mt-2"><UsageCell {...usageProps} /></div>
        <div className="flex flex-col mt-1">
          {usageMoreRows(usageProps).map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}
        </div>
      </RightBarSection>

      <RightBarSection heading="Sign-in" testId="accounts-bar-sign-in">
        <div className="flex items-center gap-2 text-[12px] leading-5 mb-1">
          <SignInDot cell={signIn} testId="accounts-bar-signin-dot" />
          <span style={{ color: TONE_COLOUR[signIn.tone] }} title={signIn.title} data-testid="accounts-bar-signin-text">{signIn.text}</span>
          <span className="ml-3" />
          <SignInDot cell={web} testId="accounts-bar-web-dot" />
          <span style={{ color: TONE_COLOUR[web.tone] }}>{`Web: ${web.text}`}</span>
        </div>
        <div className="flex flex-col min-w-0" data-testid="accounts-layers">
          <CliLayer {...layerProps} />
          <WebLayer {...layerProps} />
          {slots?.tokenRow?.(item)}
          <MachinesRow
            accountKey={item.key}
            machines={machines}
            switchOn={data.machines?.switchOn ?? false}
            onSignIn={(did) => { setMachineNotice(actions.signInOnMachine(key, did)) }}
            onAdopt={(did) => { setMachineNotice(null); actions.adoptOnMachine(key, did) }}
            {...(actions.openMachine ? { onOpen: actions.openMachine } : {})}
            control={slots?.otherMachinesControl?.(item)}
          />
        </div>
        {machineNotice && (
          <p role="alert" className="py-1 text-[12px] leading-5 truncate" style={{ color: TONE_COLOUR.danger }} title={machineNotice.title} data-testid="accounts-machines-notice">{machineNotice.text}</p>
        )}
        {shown?.where === 'sign-in' && <MessageLine message={shown} onGoTo={actions.goToSession} />}
      </RightBarSection>

      <RightBarSection heading="Running" count={item.sessions.length} testId="accounts-bar-running">
        {item.sessions.length === 0
          ? <p className="text-[12px] leading-5" style={{ color: MUTED }} data-testid="accounts-bar-running-none">{NONE}</p>
          : item.sessions.map((s) => (
            <div key={s.key} className="flex items-center gap-2 min-h-7 text-[12px] min-w-0" data-testid="accounts-bar-session">
              <span className="truncate min-w-0" style={{ color: 'var(--text-primary)' }}>{s.title}</span>
              <span className="shrink-0" style={{ color: MUTED }} data-testid="accounts-bar-session-machine">
                {s.machineId ? (data.machineNames?.[s.machineId] ?? 'Another machine') : s.overSsh ? 'Over SSH' : THIS_COMPUTER}
              </span>
              {s.from === 'tab' && s.sessionId && (
                <span className="ml-auto shrink-0"><LineButton onClick={() => actions.goToSession(s.sessionId!)} testId="accounts-bar-session-go">Go to tab</LineButton></span>
              )}
            </div>
          ))}
        {profile && data.profiles.on && <AccountIsolationNotice profileId={item.account.id} />}
      </RightBarSection>

      <RightBarSection heading="Throwaway" testId="accounts-bar-throwaway">
        <label className="flex items-center gap-2 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={item.throwaway} onChange={(e) => setThrowaway(e.target.checked, item.throwawayUntil)} data-testid="accounts-bar-throwaway-tick" />
          {THROWAWAY_ACCOUNT}
        </label>
        {item.throwaway && (
          <div className="mt-2">
            <FormRow label={DROPS_TO_FREE} testId="accounts-bar-throwaway-day">
              <DateField
                key={item.key}
                value={item.throwawayUntil}
                onChange={(day) => setThrowaway(true, day)}
                label={DROPS_TO_FREE_LABEL}
                now={() => new Date(now)}
                testId="accounts-bar-throwaway-date"
              />
            </FormRow>
          </div>
        )}
      </RightBarSection>
      {editing && identityEditable && (
        <IdentityEditor anchor={anchor} account={item.registry ?? null} snapshot={snapshot} onClose={() => setEditing(false)} testId={`accounts-identity-${item.key}`} />
      )}
      {ack && ackProvider && <ExternalAckDialog kind={ack} provider={ackProvider} snapshot={snapshot} onConfirm={confirmAck} onCancel={() => setAck(null)} />}
    </>
  )
}
