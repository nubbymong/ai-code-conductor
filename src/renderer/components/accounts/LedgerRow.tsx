// One account's line on the Accounts page (nubbymong/aicc_planning#499). The
// closed line reads across the page's four columns, Account, Usage, Sign-in
// and Web session, then the menu; what drops under it while it is open is
// OpenPart.tsx, and its sign-in layers SignInLayers.tsx. No side panel, no
// second surface. Under a profile's line, whatever its last managed launch
// could not confirm for that account (AccountIsolationNotice: a refused or
// unchecked launch; nothing when all is well, and what isolation changed is
// said once, at the page's foot). The whole line opens it (its name is the
// button, stretched over the line); its inline actions and its menu are
// their own tab stops.
//
// One rhythm and one shape (nubbymong/aicc_planning#517): every text line
// sits in a 20 px box, with 12 px above and below, and every closed line is
// 64 px, two lines. The Account cell is the name and plan; then the email and
// the roles on one line ("w***@example.com · Primary · Reviewer"), where the
// email gives way first, so the roles stay whole ("w***@exam… · Primary ·
// Reviewer"). The tabs running on it are the open line's Running row, not
// the closed line's. The toggle covers the closed line, so the line's text
// that can be cut is marked `data-cut` and the toggle shows it whole as its
// tooltip (titleOfCutUnder). The chevron and the colour chip sit in a 34 px gutter
// of their own, and the provider's mark, when both providers are listed, in
// the same gutter under the chip, so the column heading, the name and the
// email share one left edge. Lines open and close on their own: any number
// can be open at once (AccountsPage). A strong rule (ROW_RULE) parts one
// account from the next.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isAccountActive } from '../../../shared/account-types'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import type { UsageSignInProblem } from '../../../shared/usage-types'
import type { UsageSortKey } from '../../utils/accountUsageGrid'
import {
  canOfferArchive, canOfferMakeActive, canOfferMakeInactive, canOfferMakeReviewer, identityOf, providerView,
} from '../../stores/providerAccountsStore'
import { PROVIDER_NAMES } from '../../provider-names'
import { ProviderMark } from '../sidebar/Badges'
import { RowMenu, type MenuItem } from '../ui/RowMenu'
import { IdentityEditor, type LegacyIdentityEdit } from '../settings/accounts/IdentityEditor'
import { AccountIsolationNotice } from '../settings/AccountIsolationNotice'
import { ExternalAckDialog, type ExternalAck } from './ExternalAckDialog'
import { LineButton, MUTED, PlanPill, titleOfCutUnder } from './usage-parts'
import { UsageCell, usageMoreRows, type UsageCellProps } from './UsageCell'
import { CliLayer, TONE_COLOUR, WebLayer, type SignInLayersProps } from './SignInLayers'
import { OpenPart, type LineMessage } from './OpenPart'
import {
  claudeSignInCell, claudeWebCell, codexSignInCell, codexWebCell, otherMachinesLine, signInNowLine, type CellText, type LedgerItem,
} from './ledger'
import type { AccountKey, AccountsPageActions, AccountsPageData, ActionResult } from './model'
import { ACCOUNT_GUTTER, LEDGER_INSET, LEDGER_TRACKS, ROW_RULE, type LedgerLayout } from './layout'
export { ACCOUNT_GUTTER, LEDGER_INSET, LEDGER_TRACKS, USAGE_FLOOR_PX, type LedgerLayout } from './layout'

/** A status phrase on one 20 px line, with its quiet label when narrow. The
 *  label has a fixed 44 px track, so the two values of the folded cell start
 *  at one x. Under the line's toggle: cut, its words are the toggle's
 *  tooltip (`data-cut`, titleOfCutUnder). */
function Cell({ cell, label, testId }: { cell: CellText; label?: string; testId?: string }) {
  return (
    <div className="min-w-0 h-5 text-[12px] leading-5 truncate" data-cut={cell.text} data-testid={testId}>
      {label && <span className="inline-block w-11 text-[11px]" style={{ color: MUTED }} data-testid="accounts-cell-label">{label}</span>}
      <span style={{ color: TONE_COLOUR[cell.tone] }}>{cell.text}</span>
    </div>
  )
}

function ChevronGlyph({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0 transition-transform duration-[120ms] motion-reduce:transition-none" style={{ transform: open ? 'rotate(90deg)' : undefined, color: MUTED }}>
      <path d="M3.5 2L6.5 5L3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The open part's height eases in over 120 ms (not at all under reduced
 *  motion): a grid row from 0fr to 1fr. It takes the focus when clicked
 *  (tabIndex -1: never a tab stop), so after a click on its plain text the
 *  focus is still in the line and Escape closes it (AccountsPage); a mouse
 *  focus shows no ring. */
function Expand({ children, id, label }: { children: React.ReactNode; id: string; label: string }) {
  const [shown, setShown] = useState(false)
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div
      id={id}
      role="region"
      aria-label={label}
      tabIndex={-1}
      className="grid transition-[grid-template-rows] duration-[120ms] ease-out motion-reduce:transition-none"
      style={{ gridTemplateRows: shown ? '1fr' : '0fr' }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

/** Slots for later stages, so the setup token (#500) and Lend (#443) only
 *  add: a row in the open part's sign-in block, and a control beside its
 *  "Other machines" sentence. */
export interface LedgerRowSlots {
  tokenRow?: (item: LedgerItem) => React.ReactNode
  otherMachinesControl?: (item: LedgerItem) => React.ReactNode
}

export interface LedgerRowProps {
  item: LedgerItem
  data: AccountsPageData
  actions: AccountsPageActions
  sort: UsageSortKey
  open: boolean
  onToggle: () => void
  layout: LedgerLayout
  /** The page shows more than one provider's accounts: each line names its own. */
  multiProvider: boolean
  theme: 'dark' | 'light'
  nameOf: (profileId: string) => string | undefined
  slots?: LedgerRowSlots
}

export function LedgerRow({ item, data, actions, sort, open, onToggle, layout, multiProvider, theme, nameOf, slots }: LedgerRowProps) {
  // A change's answer shows in the open part, in the block whose button made
  // it; closing the line, or the next change, clears it.
  const [message, setMessage] = useState<LineMessage | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  // Signing out of, or archiving, this computer's own sign-in waits for a yes.
  const [ack, setAck] = useState<ExternalAck | null>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  // The closed line: its toggle covers it, and shows the tooltip of the cut
  // text under the pointer (titleOfCutUnder).
  const lineBox = useRef<HTMLDivElement>(null)
  const openNow = useRef(open)
  openNow.current = open
  // The line as it is drawn now: an answer that lands later reads the
  // account's record as it is then, not as it was when its button was pressed.
  const itemNow = useRef(item)
  itemNow.current = item
  useEffect(() => { if (!open) setMessage(null) }, [open])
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
  const now = data.now
  const snapshot = data.accounts
  const profile = item.source === 'profile'
  const key = item.account
  const state = item.entry.state
  const parked = state === 'parked'
  // The account must sign in again before it can be used: its Usage cell
  // carries the button, so the open part does not offer a second one.
  const blocked = state === 'sign-in'
  const providerName = providerView(snapshot, item.providerId)?.displayName ?? PROVIDER_NAMES[item.providerId]
  const regionId = `accounts-open-${item.key.replace(/[^a-zA-Z0-9-]/g, '-')}`

  /** Show a change's answer: it sits in the open part, so a refusal opens
   *  the line to show it. A refusal for the tabs holding the account names
   *  each, with Go to, and how many more hold it; main's own words stay
   *  beside them when they say something more. */
  const show = (r: ActionResult, where: LineMessage['where'], verb?: string) => {
    if (r.ok) {
      // Check sign-in's answer keeps the record it answered against.
      const reg = itemNow.current.registry
      const checked = r.checked && reg
        ? { checked: { answer: r.checked, authState: reg.lastKnownAuthState, operationalState: reg.operationalState, lifecycle: reg.lifecycle } }
        : {}
      setMessage(r.note ? { text: r.note, tone: 'muted', where, ...checked } : null)
      return
    }
    if (verb && r.sessions && r.sessions.length) {
      setMessage({
        text: `${item.name} can’t be ${verb} while these use it:`,
        tone: 'danger',
        where,
        sessions: r.sessions,
        ...(r.more ? { more: r.more } : {}),
        ...(r.messageToo ? { detail: r.message } : {}),
      })
    } else setMessage({ text: r.message, tone: 'danger', where })
    if (!openNow.current) onToggle()
  }
  const run = (where: LineMessage['where'], verb?: string) => (op: () => Promise<ActionResult>) => {
    setBusy(true)
    setMessage(null)
    void op()
      .then((r) => show(r, where, verb), () => show({ ok: false, message: 'That did not work; try again.' }, where))
      .finally(() => setBusy(false))
  }

  const active = profile ? (item.profile ? isAccountActive(item.profile) : true) : item.registry?.lifecycle === 'active'
  const setActive = (next: boolean) => run('account', next ? undefined : 'made inactive')(() => actions.setActive(key, next))
  const canMakeActive = profile ? !active : !!item.registry && canOfferMakeActive(item.registry)
  const canMakeInactive = profile ? active && !item.primary : !!item.registry && canOfferMakeInactive(snapshot, item.registry)
  const signInAgain = (k: AccountKey, problem?: UsageSignInProblem | null) => { setMessage(null); actions.signInAgain(k, problem) }

  // --- The closed line's sign-in cells ---
  const signIn: CellText = profile
    ? claudeSignInCell(item.auth, item.row, now, nameOf)
    : item.registry ? codexSignInCell(item.registry, blocked) : { text: 'Not checked yet', tone: 'muted' }
  const webUnread = !!data.profiles.webUnread?.includes(key.id)
  const web: CellText = profile
    ? claudeWebCell(data.profiles.web[key.id], webUnread, now)
    : codexWebCell(data.registry.web[key.id], now)

  // --- The menu: nothing new lives here ---
  const items: MenuItem[] = []
  const menuRun = (verb?: string) => run('account', verb)
  if (profile) {
    if (!parked && state !== 'sign-in' && state !== 'off') {
      items.push({ key: 'sign-in-now', label: 'Sign in again now', detail: signInNowLine(item.auth?.refreshTokenExpiresAt, now), onSelect: () => signInAgain(key) })
    }
    if (item.registry && canOfferMakeReviewer(snapshot, item.registry)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => menuRun()(() => actions.makeReviewer(key)) })
    if (!item.primary) {
      items.push({
        key: 'remove',
        label: 'Remove',
        separated: items.length > 0,
        onSelect: () => {
          setMessage(null)
          if (!window.confirm('Remove this account from AI Code Conductor? Your Claude login is not affected.')) return
          menuRun('removed')(() => actions.remove(key))
        },
      })
    }
  } else if (item.registry) {
    const a = item.registry
    // The registry makes only an active account that is not blocked the default.
    if (a.lifecycle === 'active' && a.operationalState !== 'blocked' && !a.isProviderDefault) items.push({ key: 'make-default', label: 'Make default', onSelect: () => menuRun()(() => actions.makeDefault(key)) })
    if (canOfferMakeReviewer(snapshot, a)) items.push({ key: 'make-reviewer', label: 'Make reviewer', onSelect: () => menuRun()(() => actions.makeReviewer(key)) })
    // Which sign-in it ends: the provider's own, not the web session's.
    // This computer's own sign-in (external) signs the provider's CLI out
    // for every app on this computer: it is named for that, comes last,
    // and asks first. So does archiving it, which is final.
    const signOutOffered = a.lastKnownAuthState !== 'signed-out' && !!providerView(snapshot, a.providerId)?.logout.enabled
    if (signOutOffered && !a.external) items.push({ key: 'sign-out', label: `Sign out of ${providerName}`, onSelect: () => menuRun()(() => actions.signOut(key)) })
    if (canOfferArchive(a)) {
      items.push({
        key: 'archive',
        label: 'Archive',
        separated: items.length > 0,
        onSelect: () => { setMessage(null); if (a.external) setAck('archive'); else menuRun('archived')(() => actions.remove(key)) },
      })
    }
    if (signOutOffered && a.external) {
      items.push({ key: 'sign-out', label: `Sign ${providerName} out on this computer...`, separated: items.length > 0, onSelect: () => { setMessage(null); setAck('logout') } })
    }
  }
  const confirmAck = () => {
    const kind = ack
    setAck(null)
    if (kind === 'logout') menuRun()(() => actions.signOut(key, true))
    else if (kind === 'archive') menuRun('archived')(() => actions.remove(key, true))
  }
  const ackProvider = item.registry ? providerView(snapshot, item.providerId) : undefined

  const chip = resolveIdentityColor(item.colourKey, theme)
  const legacy: LegacyIdentityEdit = {
    name: item.profile?.name ?? item.name,
    colourKey: item.colourKey,
    canColour: !!item.profile?.accountEmail,
    rename: (next) => actions.rename(key, next),
    recolour: (k) => actions.recolour(key, k),
  }

  // A parked account's Usage cell carries Make active, open or closed: the
  // open part's Status row does not offer a second one beside it.
  const usageOffersMakeActive = parked && canMakeActive
  const usageProps: UsageCellProps = {
    item, now, sort, expanded: open, reading: !!data.reading, nameOf, onSignInAgain: signInAgain,
    onMakeActive: canMakeActive ? () => setActive(true) : undefined,
    makeActiveBusy: busy,
  }
  // A parked line dims its words, never its Make active button.
  const quiet = parked ? 'opacity-60' : ''
  const running = item.running
  // The roles follow the email on the line's second line. The email gives
  // way first (to 4 characters), so the roles, which the closed line says
  // nowhere else, stay whole as long as they can.
  const roles = item.roles
  const rolesText = roles.join(' · ')
  const subText = [item.email, rolesText].filter(Boolean).join(' · ')
  // The provider's mark, when both providers are listed, sits in the gutter
  // of the line under the name, centred under the colour chip.
  const gutterMark = (
    <span className="w-[34px] shrink-0 flex items-center justify-end pr-[5px]" data-testid="accounts-mark-gutter">
      {multiProvider && <ProviderMark providerId={item.providerId} size={12} mono title={providerName} />}
    </span>
  )
  // Checking a sign-in leaves a note only while the account is usable.
  const shownMessage = message?.checked && item.registry?.operationalState === 'blocked' ? null : message

  const status = item.primary
    ? <span style={{ color: MUTED }}>Primary account, always active.</span>
    : active
      ? <><span>Active</span>{canMakeInactive && <LineButton onClick={() => setActive(false)} disabled={busy} testId="accounts-make-inactive">Make inactive</LineButton>}</>
      : <><span style={{ color: MUTED }}>Inactive</span>{canMakeActive && !usageOffersMakeActive && <LineButton onClick={() => setActive(true)} disabled={busy} testId="accounts-status-make-active">Make active</LineButton>}</>

  const layerProps: SignInLayersProps = {
    item, data, actions, providerName, signIn, blocked, parked, busy, onSignInAgain: (k) => signInAgain(k), run: run('sign-in'),
  }
  const cols = LEDGER_TRACKS[layout]

  return (
    <div
      // The hover tint and the open line's panel are one box: the inset row.
      className={`${LEDGER_INSET} border-b ${open ? '' : 'hover:bg-[color-mix(in_srgb,var(--surface-panel)_55%,transparent)]'}`}
      style={{ borderColor: ROW_RULE, background: open ? 'var(--surface-panel)' : undefined }}
      data-testid="accounts-row"
      data-account-key={item.key}
      data-state={state}
      data-open={open ? 'true' : undefined}
    >
      <div ref={lineBox} className={`relative grid ${cols} gap-x-4 items-start py-3 min-h-16`} data-testid="accounts-line">
        {/* Account: the chevron and chip in the gutter, then two lines (the name; the email and the roles). */}
        <div className={`min-w-0 ${ACCOUNT_GUTTER} ${quiet}`} data-testid="accounts-account-cell">
          <div className="-ml-[34px] flex items-center gap-2 h-5 min-w-0">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? regionId : undefined}
              onClick={onToggle}
              onMouseMove={titleOfCutUnder(lineBox)}
              className="inline-flex items-center min-w-0 h-5 text-left rounded-[4px] focus-ring after:content-[''] after:absolute after:inset-0"
              data-testid="accounts-row-toggle"
            >
              <span className="w-[34px] shrink-0 flex items-center gap-1.5" aria-hidden="true">
                <ChevronGlyph open={open} />
                <span className="inline-block w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: chip }} />
              </span>
              <span className="text-[13px] font-medium leading-5 truncate" style={{ color: 'var(--text-primary)' }} data-cut={item.name} data-testid="accounts-name">{item.name}</span>
            </button>
            {item.plan && <PlanPill testId="accounts-plan">{item.plan}</PlanPill>}
          </div>
          {(item.email || roles.length > 0 || multiProvider) && (
            <div className="-ml-[34px] flex items-center h-5 min-w-0 text-[12px] leading-5" style={{ color: MUTED }} data-testid="accounts-subline">
              {gutterMark}
              <span className="flex min-w-0" data-testid="accounts-subtext">
                {item.email && <span className="truncate min-w-[4ch] shrink-[1000]" data-cut={subText} data-testid="accounts-email">{item.email}</span>}
                {item.email && roles.length > 0 && <span className="shrink-0 whitespace-pre" data-testid="accounts-subtext-separator">{' · '}</span>}
                {roles.length > 0 && <span className="truncate min-w-0" data-cut={subText} data-testid="accounts-roles">{rolesText}</span>}
              </span>
            </div>
          )}
        </div>
        {/* Usage */}
        <div className="min-w-0"><UsageCell {...usageProps} /></div>
        {/* Sign-in and Web session */}
        {layout === 'wide'
          ? (
            <>
              <div className={quiet}><Cell cell={signIn} testId="accounts-sign-in-cell" /></div>
              <div className={quiet}><Cell cell={web} testId="accounts-web-cell" /></div>
            </>
          )
          : (
            <div className={`min-w-0 flex flex-col ${quiet}`}>
              <Cell cell={signIn} label="Sign-in" testId="accounts-sign-in-cell" />
              <Cell cell={web} label="Web" testId="accounts-web-cell" />
            </div>
          )}
        {/* Menu: its 24 px button centred on the name's 20 px line. RowMenu's
            wrapper is made a flex box, so no line box under the button pushes
            it 2 px down. */}
        <div className="relative z-[1] -mt-0.5 flex justify-end [&>div]:flex" data-testid="accounts-menu-cell">
          <RowMenu items={items} disabled={items.length === 0} label={`More actions for ${item.name}`} testId="accounts-menu" itemTestId={(k) => `accounts-menu-${k}`} width={236} />
        </div>
      </div>
      {open && (
        <Expand id={regionId} label={`${item.name}: manage`}>
          <OpenPart
            layout={layout}
            cols={cols}
            identity={{ name: item.name, chip, onEdit: () => setEditing((e) => !e), anchor }}
            linked={item.linked}
            status={status}
            reviews={item.reviews}
            running={running}
            usageRows={usageMoreRows(usageProps)}
            layers={<><CliLayer {...layerProps} /><WebLayer {...layerProps} /></>}
            tokenRow={slots?.tokenRow?.(item)}
            otherMachines={otherMachinesLine(providerName)}
            otherMachinesControl={slots?.otherMachinesControl?.(item)}
            message={shownMessage}
            onGoTo={actions.goToSession}
          />
        </Expand>
      )}
      {profile && data.profiles.on && <div className={`${ACCOUNT_GUTTER} [&:not(:empty)]:pb-3`} data-testid="accounts-isolation"><AccountIsolationNotice profileId={key.id} /></div>}
      {ack && ackProvider && (
        <ExternalAckDialog kind={ack} provider={ackProvider} snapshot={snapshot} onConfirm={confirmAck} onCancel={() => setAck(null)} />
      )}
      {editing && (
        <IdentityEditor
          anchor={anchor}
          account={item.registry ?? null}
          snapshot={snapshot}
          // A Claude Code profile edits its own name and colour until its
          // mirrored account has an identity; a registry account never does.
          legacy={profile && !(item.registry && identityOf(snapshot, item.registry)) ? legacy : undefined}
          onClose={() => setEditing(false)}
          testId={`accounts-identity-${item.key}`}
        />
      )}
    </div>
  )
}
