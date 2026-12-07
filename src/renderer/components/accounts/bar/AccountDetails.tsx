// The right bar's details mode (2.1.3-beta.31, nubbymong/aicc_planning#534,
// point 6): it opens on a line's click. Name (renamed in place), colour
// (swatches named by their hue), email, plan, roles, the Active switch; the
// weekly curve with its reset marked, and every window the account reports
// (dot, "N% used", hours to its reset; the exact time in the tooltip) under
// "Last reading N ago"; sign-in and web session with their actions (the
// SignInLayers rows); the sessions running on it with their machine and "Go
// to tab"; the Throwaway tick with its day. The "..." in its head keeps the
// rare actions the ledger line's menu had. A change here shows on the line
// at once (the page applies it before main answers: onEdited).
import React, { useEffect, useRef, useState } from 'react'
import type { AccountUsagePoint } from '../../../../shared/account-types'
import { IDENTITY_COLOR_KEYS, resolveIdentityColor, type IdentityColorKey } from '../../../../shared/identity-colors'
import { swatchWords } from '../../../../shared/identity-hue-names'
import { relAgo } from '../../../../shared/usage-labels'
import {
  canOfferArchive, canOfferMakeActive, canOfferMakeInactive, canOfferMakeReviewer, providerView,
} from '../../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../../provider-names'
import { DateField } from '../../DateField'
import { RightBar, RightBarSection } from '../../RightBar'
import { LineButton } from '../../rows/RowParts'
import { RowMenu, type MenuItem } from '../../ui/RowMenu'
import { SignInDot } from '../AccountLine'
import { ExternalAckDialog, type ExternalAck } from '../ExternalAckDialog'
import { FORM_LABEL_TRACK } from '../layout'
import { signInCellOf, signInNowLine, webCellOf, type LedgerItem } from '../ledger'
import type { AccountsPageActions, AccountsPageData, ActionResult, HoldingTab } from '../model'
import { CliLayer, TONE_COLOUR, WebLayer, type SignInLayersProps } from '../SignInLayers'
import { FormRow, MUTED, PlanPill } from '../usage-parts'
import { UsageCell, lastReadingAt, usageMoreRows } from '../UsageCell'

/** What the bar changed, for the line to show before main answers. */
export interface LineEdit {
  name?: string
  colourKey?: IdentityColorKey
  throwaway?: boolean
  /** With `throwaway`: its day, or null for none entered. */
  throwawayUntil?: string | null
}

/** The throwaway warning: the app cannot read the day. */
export const THROWAWAY_WARNING = 'The app cannot detect the day this account drops to the free plan. Enter it here.'

interface Message { text: string; tone: 'danger' | 'muted'; sessions?: readonly HoldingTab[]; more?: number; detail?: string }

/** The weekly window's readings over the last 8 days, as a curve, each
 *  reset marked with a tick. */
export function WeeklyCurve({ points, now }: { points: readonly AccountUsagePoint[]; now: number }) {
  const W = 320
  const H = 56
  const span = 8 * 86_400_000
  const from = now - span
  const shown = points.filter((p) => p.at >= from && p.at <= now && Number.isFinite(p.percent))
  if (shown.length === 0) {
    return <p className="text-[11px] leading-5" style={{ color: MUTED }} data-testid="accounts-weekly-curve-empty">No weekly readings kept yet.</p>
  }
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

function MessageLine({ message, onGoTo }: { message: Message; onGoTo: (sessionId: string) => void }) {
  return (
    <div className="flex flex-col gap-1 text-[12px] leading-5" style={{ color: message.tone === 'danger' ? TONE_COLOUR.danger : MUTED }} role="status" data-testid="accounts-bar-message">
      <span>{message.text}</span>
      {message.sessions?.map((s) => (
        <span key={s.id} className="flex items-center gap-2 min-w-0" style={{ color: 'var(--text-secondary)' }}>
          <span className="truncate min-w-0">{s.title}</span>
          <LineButton onClick={() => onGoTo(s.id)} testId="accounts-bar-message-go">Go to</LineButton>
        </span>
      ))}
      {!!message.more && <span>{`and ${message.more} more`}</span>}
      {message.detail && <span>{message.detail}</span>}
    </div>
  )
}

export interface AccountDetailsProps {
  item: LedgerItem
  data: AccountsPageData
  now: number
  theme: 'dark' | 'light'
  actions: AccountsPageActions
  nameOf: (profileId: string) => string | undefined
  onClose: () => void
  /** A change made here, for the line to show at once; undefined clears it. */
  onEdited: (key: string, edit: LineEdit | undefined) => void
  /** Changes each time Rename is chosen from the line's menu: the name field takes focus, its text selected. */
  focusName?: number
}

export function AccountDetails({ item, data, now, theme, actions, nameOf, onClose, onEdited, focusName }: AccountDetailsProps) {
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
  const [message, setMessage] = useState<Message | null>(null)
  const [ack, setAck] = useState<ExternalAck | null>(null)

  // Another account opened in the same bar: its own name, no old message.
  useEffect(() => { setName(item.name); committed.current = item.name; setMessage(null) }, [item.key]) // eslint-disable-line react-hooks/exhaustive-deps

  const show = (r: ActionResult, verb?: string) => {
    if (r.ok) { setMessage(r.note ? { text: r.note, tone: 'muted' } : null); return }
    if (verb && r.sessions?.length) {
      setMessage({ text: `${item.name} can’t be ${verb} while these use it:`, tone: 'danger', sessions: r.sessions, ...(r.more ? { more: r.more } : {}), ...(r.messageToo ? { detail: r.message } : {}) })
    } else setMessage({ text: r.message, tone: 'danger' })
  }
  const run = (verb?: string) => (op: () => Promise<ActionResult>) => {
    setBusy(true)
    setMessage(null)
    void op().then((r) => show(r, verb), () => show({ ok: false, message: 'That did not work; try again.' })).finally(() => setBusy(false))
  }
  /** A name, colour or throwaway change: on the line at once, undone when refused. */
  const edit = (patch: LineEdit, op: () => Promise<string | null>) => {
    onEdited(item.key, patch)
    setMessage(null)
    void op().then(
      (why) => { if (why) { onEdited(item.key, undefined); setMessage({ text: why, tone: 'danger' }) } },
      () => { onEdited(item.key, undefined); setMessage({ text: 'That did not work; try again.', tone: 'danger' }) },
    )
  }

  const commitName = () => {
    const next = name.trim()
    if (!next || next === committed.current.trim()) { if (!next) setName(committed.current); return }
    committed.current = next
    edit({ name: next }, () => actions.rename(key, next))
  }
  const pickColour = (k: IdentityColorKey) => {
    if (k === item.colourKey) return
    edit({ colourKey: k }, () => actions.recolour(key, k))
  }
  const setThrowaway = (on: boolean, until?: string) => {
    edit({ throwaway: on, throwawayUntil: on ? (until ?? null) : null }, () => actions.setThrowaway(key, on, on ? until : undefined))
  }

  const active = item.active
  const canMakeActive = profile ? !active : !!item.registry && canOfferMakeActive(item.registry)
  const canMakeInactive = profile ? active && !item.primary : !!item.registry && canOfferMakeInactive(snapshot, item.registry)
  const setActive = (next: boolean) => run(next ? undefined : 'made inactive')(() => actions.setActive(key, next))

  // The rare actions: what the ledger line's "..." had (LedgerRow.tsx:219-260).
  const items: MenuItem[] = []
  if (profile) {
    if (!parked && state !== 'sign-in' && state !== 'off') {
      items.push({ key: 'sign-in-now', label: 'Sign in again now', detail: signInNowLine(item.auth?.refreshTokenExpiresAt, now), onSelect: () => actions.signInAgain(key) })
    }
    if (item.registry && canOfferMakeReviewer(snapshot, item.registry)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => run()(() => actions.makeReviewer(key)) })
    if (!item.primary) {
      items.push({
        key: 'remove',
        label: 'Remove',
        separated: items.length > 0,
        onSelect: () => {
          if (!window.confirm('Remove this account from AI Code Conductor? Your Claude login is not affected.')) return
          run('removed')(() => actions.remove(key))
        },
      })
    }
  } else if (item.registry) {
    const a = item.registry
    if (a.lifecycle === 'active' && a.operationalState !== 'blocked' && !a.isProviderDefault) items.push({ key: 'make-default', label: 'Make default', onSelect: () => run()(() => actions.makeDefault(key)) })
    if (canOfferMakeReviewer(snapshot, a)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => run()(() => actions.makeReviewer(key)) })
    const signOutOffered = a.lastKnownAuthState !== 'signed-out' && !!providerView(snapshot, a.providerId)?.logout.enabled
    if (signOutOffered && !a.external) items.push({ key: 'sign-out', label: `Sign out of ${providerName}`, onSelect: () => run()(() => actions.signOut(key)) })
    if (canOfferArchive(a)) {
      items.push({ key: 'archive', label: 'Archive', separated: items.length > 0, onSelect: () => { if (a.external) setAck('archive'); else run('archived')(() => actions.remove(key)) } })
    }
    if (signOutOffered && a.external) items.push({ key: 'sign-out', label: `Sign ${providerName} out on this computer...`, separated: items.length > 0, onSelect: () => setAck('logout') })
  }
  const confirmAck = () => {
    const kind = ack
    setAck(null)
    if (kind === 'logout') run()(() => actions.signOut(key, true))
    else if (kind === 'archive') run('archived')(() => actions.remove(key, true))
  }

  const ackProvider = item.registry ? providerView(snapshot, item.providerId) : undefined
  const signIn = signInCellOf(item, now, nameOf)
  const web = webCellOf(item, data, now)
  const layerProps: SignInLayersProps = {
    item, data, actions, providerName, signIn, blocked, parked, busy, onSignInAgain: (k) => actions.signInAgain(k), run: run(),
  }
  const lastAt = lastReadingAt(item)
  const usageProps = { item, now, reading: !!data.reading, nameOf, onSignInAgain: actions.signInAgain, ...(parked && canMakeActive ? { onMakeActive: () => setActive(true), makeActiveBusy: busy } : {}) }
  const email = item.email || item.profile?.accountEmail || null
  const chip = resolveIdentityColor(item.colourKey, theme)

  return (
    <RightBar
      mode="details"
      title={item.name}
      accent={chip}
      onClose={onClose}
      actions={<RowMenu items={items} disabled={items.length === 0} label={`More actions for ${item.name}`} testId="accounts-bar-menu" itemTestId={(k) => `accounts-bar-menu-${k}`} width={236} />}
      testId="accounts-bar"
    >
      <RightBarSection testId="accounts-bar-account">
        <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Name</span>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitName() } }}
            maxLength={120}
            className="w-full h-7 px-2 rounded-[6px] border text-[12.5px] focus-ring-strong"
            style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            data-testid="accounts-bar-name"
          />
        </label>
        <div className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center mt-2`}>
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
        </div>
        <div className="flex flex-col mt-1">
          {email && <FormRow label="Email" testId="accounts-bar-email"><span className="truncate min-w-0">{email}</span></FormRow>}
          {item.plan && <FormRow label="Plan" testId="accounts-bar-plan"><PlanPill>{item.plan}</PlanPill></FormRow>}
          {item.roles.length > 0 && <FormRow label="Roles" testId="accounts-bar-roles"><span>{item.roles.join(' · ')}</span></FormRow>}
          <FormRow label="Active" testId="accounts-bar-active-row">
            <Switch
              on={active}
              onChange={setActive}
              disabled={busy || item.primary || (active ? !canMakeInactive : !canMakeActive)}
              label={active ? 'Active: may be picked for sessions' : 'Inactive: not picked for sessions'}
              testId="accounts-bar-active"
            />
            <span style={{ color: MUTED }}>{item.primary ? 'Primary account, always active.' : active ? 'Active' : 'Inactive'}</span>
          </FormRow>
          {item.reviews && <FormRow label="Reviews" testId="accounts-bar-reviews"><span style={{ color: MUTED }}>{item.reviews}</span></FormRow>}
        </div>
        {message && <div className="mt-2"><MessageLine message={message} onGoTo={actions.goToSession} /></div>}
      </RightBarSection>

      <RightBarSection heading="Usage" aside={lastAt !== null ? `Last reading ${relAgo(lastAt, now)}` : undefined} testId="accounts-bar-usage">
        <WeeklyCurve points={item.history?.weekly ?? []} now={now} />
        <div className="mt-2"><UsageCell {...usageProps} /></div>
        <div className="flex flex-col mt-1">
          {usageMoreRows(usageProps).map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}
        </div>
      </RightBarSection>

      <RightBarSection heading="Sign-in" testId="accounts-bar-sign-in">
        <div className="flex items-center gap-2 text-[12px] leading-5 mb-1">
          <SignInDot cell={signIn} testId="accounts-bar-signin-dot" />
          <span style={{ color: TONE_COLOUR[signIn.tone] }}>{signIn.text}</span>
          <span className="ml-3" />
          <SignInDot cell={web} testId="accounts-bar-web-dot" />
          <span style={{ color: TONE_COLOUR[web.tone] }}>{`Web: ${web.text}`}</span>
        </div>
        <div className="flex flex-col min-w-0" data-testid="accounts-layers">
          <CliLayer {...layerProps} />
          <WebLayer {...layerProps} />
        </div>
      </RightBarSection>

      <RightBarSection heading="Running" count={item.sessions.length} testId="accounts-bar-running">
        {item.sessions.length === 0
          ? <p className="text-[12px] leading-5" style={{ color: MUTED }}>No session runs on it now.</p>
          : item.sessions.map((s) => (
            <div key={s.key} className="flex items-center gap-2 min-h-7 text-[12px] min-w-0" data-testid="accounts-bar-session">
              <span className="truncate min-w-0" style={{ color: 'var(--text-primary)' }}>{s.title}</span>
              <span className="shrink-0" style={{ color: MUTED }} data-testid="accounts-bar-session-machine">
                {s.machineId ? (data.machineNames?.[s.machineId] ?? 'Another machine') : s.overSsh ? 'Over SSH' : 'This computer'}
              </span>
              {s.from === 'tab' && s.sessionId && (
                <span className="ml-auto shrink-0"><LineButton onClick={() => actions.goToSession(s.sessionId!)} testId="accounts-bar-session-go">Go to tab</LineButton></span>
              )}
            </div>
          ))}
      </RightBarSection>

      <RightBarSection heading="Throwaway" testId="accounts-bar-throwaway">
        <label className="flex items-center gap-2 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={item.throwaway} onChange={(e) => setThrowaway(e.target.checked, item.throwawayUntil)} data-testid="accounts-bar-throwaway-tick" />
          Throwaway: it drops to the free plan on a day
        </label>
        {item.throwaway && (
          <div className="flex flex-col gap-1.5 mt-2">
            <DateField
              key={item.key}
              value={item.throwawayUntil}
              onChange={(day) => setThrowaway(true, day)}
              label="The date it drops to the free plan"
              now={() => new Date(now)}
              testId="accounts-bar-throwaway-date"
            />
            <p className="text-[11px] leading-4" style={{ color: 'var(--status-warning)' }} data-testid="accounts-bar-throwaway-warning">{THROWAWAY_WARNING}</p>
          </div>
        )}
      </RightBarSection>
      {ack && ackProvider && <ExternalAckDialog kind={ack} provider={ackProvider} snapshot={snapshot} onConfirm={confirmAck} onCancel={() => setAck(null)} />}
    </RightBar>
  )
}
