import React, { useCallback, useEffect, useRef, useState } from 'react'
import { DialogButton } from './ui/Dialog'
import { REMOTE_ROUTE_POINTS, machineCliVersions, type RemoteActionResult, type RemoteMachineSessions, type RemoteMachineView, type RemoteMachinesState } from '../../shared/remote-machines'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { useConfigStore } from '../stores/configStore'
import { useSessionStore } from '../stores/sessionStore'
import { useLaunchSessionAction } from '../hooks/useLaunchConfig'
import { keptRows, keptState, type KeptRow } from '../utils/keptRows'
import { ROW_CLASS, RowButton, RowDot, RowState, TerminalBadge } from './MachineRows'
import { persistSessionState } from '../session-persistence'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { profilesInAddedOrder, useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import type { HostAccountSignIn, HostMachineAccounts } from '../../shared/host-accounts'
import type { ProviderId } from '../../shared/providers'
import { ProviderMark } from './sidebar/Badges'
import { PROVIDER_NAMES } from '../provider-names'
import {
  adoptTitleOn, adoptableIds, earlierInstallStayText, elsewhereStayText, hostAccountNamer, hostEarlierInstall, hostElsewhere, joinListings, listingCount, machineAccountLine, machineLabel, oldMarkerStayText, machineOwnSignOutText, ownStaysText, removeListing, removeNotAnsweringText, sessionMachine, signInOnTitle, type RemovePart,
} from '../utils/hostAccounts'
import { openHostSignInTab } from '../utils/hostSignIn'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { hostSignInWords, registryHostAccounts, registryHostNamer, registryHostProviders, sessionHostAccountId } from '../utils/hostProviderAccounts'
import { NOT_HELD_ACCOUNT } from '../../shared/host-accounts'
import { MachineMark } from './MachineMark'
import type { MachineKind } from '../../shared/machine-kinds'
import {
  MACHINE_FAMILIES, MACHINE_SORTS, NO_FILTER, STATUS_FILTERS, accountMark, accountsSummary, filtering, listCountText, matchesFilter, seenText, shortAddress, sortMachines,
  type ListedMachine, type MachineFamily, type MachineFilter, type MachineSort, type RowTone, type StatusFilter,
} from '../utils/machineList'

// The Machines page's other machines (2.1.3-beta.17, plan section A2): Add a
// Linux machine on a saved SSH config, after a question that says what goes
// there; each added machine's card with Check and Remove. It reads on open,
// each time its tab comes back to the front, and after each action. Shown
// only where the app can run remote sessions through the session helper
// (Windows); nothing is shown elsewhere, or by an app without the doors.
//
// 2.1.3-beta.20 section 5 (frame 4 of the approved mockup "Accounts across
// machines", Claude Code rows only): each card lists this computer's accounts
// with their sign-in there (Sign in, Sign out; the machine's own sign-in asks
// first, Q5), and Remove lists the accounts it signs out first, or, when the
// machine does not answer, what stays signed in there.
//
// 2.1.3-beta.23 (aicc_planning#464, the approved mockup "machines-464" v2 and
// v3's toolbar): "Other machines (preview)". Each card leads with its
// system's mark (MachineMark), names its system and version with its
// architecture, says when the machine last answered (or that it did not),
// and folds its accounts to one line that opens to the rows. Which tabs go
// through the helper, and how accounts sign in, is said once, behind How
// remote tabs work beside the title. With many machines the list filters
// (name or address, kind, status) and sorts (last seen, name, kind); a machine
// being added is a card of its own, last, with the install question. Account
// rows and kept-session rows are one line each (MachineRows): a mark, the
// name, a dot with a few words, and small buttons; the longer sentence is the
// hover text.

/** The provider whose account profiles sign in on machines (2.1.3-beta.25
 *  plan phase 4: a registry provider's, Codex's, are listed after them). */
const HOST_PROVIDER: ProviderId = 'claude'

interface Notice { ok: boolean; text: string }

/** One account's row on a machine's card (the approved mockup's one-line
 *  row): the provider mark, the account, its sign-in there in a few words
 *  (the longer sentence is the hover text), and Sign in, Sign out or Adopt.
 *  The card is the machine's own, so the words and buttons leave its name out;
 *  each button's hover text and accessible name keep it. */
function AccountRow({ provider = HOST_PROVIDER, who, said, line, label, busy, switchOn, tabOpen, onSignIn, onSignOut, onAdopt, adoptTitle }: {
  /** 2.1.3-beta.25 phase 4: whose account it is (its mark and name). */
  provider?: ProviderId
  who: string
  /** Final review (F-3): how a sentence names it (CardAccounts.nameOf). */
  said: string
  line: ReturnType<typeof machineAccountLine>
  label: string
  busy: boolean
  switchOn: boolean
  tabOpen: boolean
  onSignIn: () => void
  onSignOut: () => void
  /** Round 2 (R2-1): Adopt the machine's folders that may be this computer's own (asks first). */
  onAdopt: () => void
  /** Round 3 (R3-3): the Adopt button's hover text, naming what it adopts there. */
  adoptTitle?: string
}) {
  return (
    <div className={`${ROW_CLASS} grid-cols-[16px_minmax(5rem,1fr)_minmax(104px,auto)_auto]`} data-testid="remote-account-row" data-who={who} data-provider={provider}>
      <span title={PROVIDER_NAMES[provider]}><ProviderMark providerId={provider} size={14} /></span>
      <span className="truncate font-medium min-w-0" style={{ color: 'var(--text-primary)' }} title={who}>
        {who}<span className="sr-only"> {PROVIDER_NAMES[provider]}</span>
      </span>
      <RowState tone={line.tone} text={line.text} more={line.sub ?? line.title} muted={line.muted} testId="remote-account-state" moreTestId="remote-account-sub" />
      <span className="justify-self-end flex items-center gap-1.5">
        {line.action === 'sign-in' && (
          <RowButton
            disabled={busy || !switchOn}
            title={switchOn ? signInOnTitle(label, hostSignInWords(provider)) : 'Remote sessions through the session helper are off. Turn them on in Settings, General, under Terminal.'}
            aria-label={`Sign in ${said} on ${label}`}
            onClick={onSignIn}
            data-testid="remote-account-signin"
          >
            Sign in
          </RowButton>
        )}
        {line.action === 'sign-out' && (
          <RowButton
            disabled={busy || tabOpen}
            title={tabOpen ? 'A tab runs on this account here' : `Sign ${said} out on ${label}`}
            aria-label={`Sign out ${said} on ${label}`}
            onClick={onSignOut}
            data-testid="remote-account-signout"
          >
            Sign out
          </RowButton>
        )}
        {line.action === 'adopt' && (
          <RowButton disabled={busy} title={adoptTitle} aria-label={`Adopt ${said} on ${label}`} onClick={onAdopt} data-testid="remote-account-adopt">
            Adopt
          </RowButton>
        )}
      </span>
    </div>
  )
}

/** A card's accounts (the mockup's fold): one line while closed ("Work signed
 *  in, Personal not"), and the rows with their buttons when opened. */
function AccountsFold({ summary, rows }: { summary: string; rows: React.ReactNode }) {
  return (
    <details className="group border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }} data-testid="remote-machine-accounts">
      <summary className="grid grid-cols-[16px_minmax(0,1fr)] items-center gap-2.5 min-h-[24px] cursor-pointer list-none text-xs focus-ring rounded [&::-webkit-details-marker]:hidden" style={{ color: 'var(--text-secondary)' }}>
        <span className="justify-self-center w-0 h-0 border-y-4 border-y-transparent border-l-[5px] group-open:rotate-90 transition-transform" style={{ borderLeftColor: 'var(--text-muted)' }} aria-hidden="true" />
        <span className="truncate group-open:hidden" data-testid="remote-accounts-summary">{summary}</span>
        <span className="hidden group-open:block text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>Accounts</span>
      </summary>
      <div className="flex flex-col">{rows}</div>
    </details>
  )
}

function KeptSessions({ rows, switchOn, busy, onReattach, onEnd }: {
  rows: KeptRow[]
  switchOn: boolean
  busy: boolean
  onReattach: (row: KeptRow) => void
  onEnd: (row: KeptRow) => void
}) {
  if (rows.length === 0) return null
  return (
    <ul className="flex flex-col border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }} aria-label="Sessions kept here" data-testid="remote-kept-sessions">
      {rows.map((r) => {
        const st = keptState(r)
        return (
          <li key={r.session.sid} className={`${ROW_CLASS} grid-cols-[16px_minmax(0,1fr)_auto_auto]`} data-testid="remote-kept-session" data-sid={r.session.sid}>
            <TerminalBadge title="Session kept on this machine" />
            <span className="truncate font-medium min-w-0" style={{ color: 'var(--text-primary)' }} title={r.label}>{r.label}</span>
            <RowState tone={st.tone} text={st.text} more={st.more} testId="remote-kept-state" />
            <span className="justify-self-end flex items-center gap-1.5">
              {!r.open && r.session.untilEnded && r.config && (
                <RowButton
                  disabled={busy}
                  onClick={() => onReattach(r)}
                  title={switchOn ? 'Open it in a tab again' : 'Remote sessions through the session helper are off'}
                  aria-label={`Re-attach ${r.label}`}
                  data-testid="remote-kept-reattach"
                >
                  Re-attach
                </RowButton>
              )}
              {(!r.open || !r.session.attached) && (
                <RowButton danger disabled={busy} onClick={() => onEnd(r)} aria-label={`End ${r.label}`} data-testid="remote-kept-end">End</RowButton>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function when(ms: number): string {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return 'an unknown time'
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

/** A status pill: its words, in its tone's colour. */
function Pill({ tone, title, testId, children }: { tone: 'ok' | 'warn' | 'off'; title?: string; testId?: string; children: React.ReactNode }) {
  const color = tone === 'ok' ? 'var(--status-success)' : tone === 'warn' ? 'var(--status-warning)' : 'var(--text-muted)'
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[11px] leading-4 font-medium px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
      title={title}
      data-testid={testId}
      data-tone={tone}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  )
}

/** A card's head: the mark, the name with its status, the system line and the address line. */
function CardHead({ mark, dim, name, title, status, system, address, children, actions }: {
  mark: MachineKind
  dim?: boolean
  name: string
  title?: string
  status: React.ReactNode
  system: React.ReactNode
  address: React.ReactNode
  children?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-3">
      <MachineMark kind={mark} dim={dim} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap min-h-[20px]">
          <span className="text-sm font-semibold truncate min-w-0" style={{ color: 'var(--color-text)' }} title={title}>{name}</span>
          {status}
        </div>
        {system}
        {address}
        {children}
      </div>
      {actions}
    </div>
  )
}

/** The system line: its name and version, with its architecture as a chip. */
function SystemLine({ os, arch, muted, testId }: { os: string; arch?: string; muted?: boolean; testId: string }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap mt-[3px] text-xs" style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }} data-testid={testId}>
      <span>{os}</span>
      {arch && <span className="font-mono text-[10.5px] leading-[14px] px-[5px] rounded border" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }} data-testid="remote-machine-arch">{arch}</span>}
    </div>
  )
}

/** 2.1.3-beta.20 section 5: what a machine's card shows of its accounts, and
 *  what its rows do. Absent: an app without the accounts doors. */
interface CardAccounts {
  /** 2.1.3-beta.25 plan phase 4: whose accounts these are. Absent: Claude Code's. */
  provider?: ProviderId
  /** The machine's last read (undefined: never read this run). */
  read: HostMachineAccounts | undefined
  /** This computer's accounts of that provider, in their order: id and name. */
  profiles: Array<{ id: string; name: string }>
  /** Final review (F-3): how a sentence names an account (Remove's, the
   *  machine's own sign-out, a row's line): hostAccountNamer with
   *  NAMELESS_ACCOUNT, as Adopt's hover names it (round 3, F3-1: and one
   *  this computer does not hold as NOT_HELD_ACCOUNT, as main does). */
  nameOf: (profileId: string) => string
  /** A tab on that account runs on this machine now (Sign out waits for it). */
  tabOn: (profileId: string) => boolean
  onSignIn: (profileId: string) => void
  /** `confirmMachineOwn`: the user confirmed signing out the machine's own sign-in. */
  onSignOut: (profileId: string, confirmMachineOwn: boolean) => Promise<'done' | 'confirm'>
  /** Round 2 (R2-1): Adopt the machine's folders that may be this computer's own (asks first). */
  onAdopt: () => void
  /** Round 5 (R5-3): the Adopt button's hover text, from adoptTitleOn, the
   *  helper the account card's uses, naming the accounts as the confirm does. */
  adoptTitle: string
}

function MachineCard({ m, now, switchOn, busy, onCheck, onRemove, onAsk, kept, keptWhy, onReattach, onEnd, accounts, moreAccounts = [] }: {
  m: RemoteMachineView
  /** The time the card's "Seen" words are counted from. */
  now: number
  switchOn: boolean
  busy: boolean
  onCheck: () => void
  /** Remove (`forget`: the machine did not answer, and the user chose to
   *  remove it anyway); what it answered, or null when the app did not. */
  onRemove: (forget: boolean) => Promise<RemoteActionResult | null>
  /** The Remove question opens: the page clears the last action's notice,
   *  so an old answer does not sit under a new question (2.1.3-beta.18
   *  release smoke). */
  onAsk: () => void
  /** 2.1.3-beta.19: the sessions its helper keeps, by list mode, or why they were not read. */
  kept: KeptRow[]
  keptWhy?: string
  onReattach: (row: KeptRow) => void
  onEnd: (row: KeptRow) => void
  /** 2.1.3-beta.20 section 5 (frame 4): its accounts. */
  accounts?: CardAccounts
  /** 2.1.3-beta.25 plan phase 4: the accounts of each provider whose
   *  accounts sign in on machines as registry accounts (Codex), each set
   *  listed after them, with the same rows. */
  moreAccounts?: CardAccounts[]
}) {
  // The Remove question: as asked, or again in the not-answering words
  // after a Remove that could not reach the machine (frame 4's variant).
  const [confirming, setConfirming] = useState<false | 'ask' | 'not-answering'>(false)
  // Q5: the machine's own sign-in is signed out only after this confirm.
  const [ownConfirm, setOwnConfirm] = useState<string | null>(null)
  const label = machineLabel(m)
  // Final review round 3 (F3-1): with no accounts listed, no id is one this computer holds.
  const nameOf = accounts?.nameOf ?? hostAccountNamer([], undefined)
  // 2.1.3-beta.25 phase 4: Remove signs out every provider's folders there, so its listing names them all.
  // Fix round 1: each provider's part keeps its own words for the not-answering question.
  const parts: RemovePart[] = [
    { listing: removeListing(accounts?.read, nameOf), words: hostSignInWords(accounts?.provider) },
    ...moreAccounts.map((set) => ({ listing: removeListing(set.read, set.nameOf), words: hostSignInWords(set.provider), named: true, holdsNone: set.profiles.length === 0 })),
  ]
  const listing = parts.slice(1).reduce((l, p) => joinListings(l, p.listing), parts[0].listing)
  // How many accounts Remove signs out there first (its counted item counts each).
  const signingOut = listingCount(listing)
  const down = !m.reachable
  const remove = async (forget: boolean) => {
    setConfirming(false)
    const r = await onRemove(forget)
    if (r && !r.ok && r.notAnswering && !forget) { onAsk(); setConfirming('not-answering') }
  }
  // 2.1.3-beta.25 phase 4: the set an account id is in (each provider's ids are its own shape).
  const setOf = (profileId: string): CardAccounts | undefined => [accounts, ...moreAccounts].find((x) => x?.profiles.some((p) => p.id === profileId) || x?.read?.accounts.some((a) => a.profileId === profileId))
  const signOut = async (profileId: string, confirmed: boolean) => {
    const set = setOf(profileId)
    if (!set) return
    setOwnConfirm(null)
    const a = set.read?.accounts.find((x) => x.profileId === profileId)
    // The last read says it is the machine's own sign-in: ask before anything runs.
    if (!confirmed && a?.state === 'machine-own' && !a.folder) { onAsk(); setOwnConfirm(profileId); return }
    if ((await set.onSignOut(profileId, confirmed)) === 'confirm') { onAsk(); setOwnConfirm(profileId) }
  }
  const accountOf = (id: string, set: CardAccounts | undefined = accounts): HostAccountSignIn | undefined => set?.read?.accounts.find((x) => x.profileId === id)
  const rowOf = (p: { id: string; name: string }, set: CardAccounts | undefined = accounts) => {
    const a = accountOf(p.id, set)
    const why = set?.read && !set.read.ok ? set.read.why : undefined
    const said = (set?.nameOf ?? nameOf)(p.id)
    return (
      <AccountRow
        key={p.id}
        {...(set?.provider ? { provider: set.provider } : {})}
        who={p.name}
        said={said}
        line={machineAccountLine(a, label, said, { why, elsewhere: hostElsewhere(set?.read, p.id), earlierInstall: hostEarlierInstall(set?.read, p.id) })}
        onAdopt={() => set?.onAdopt()}
        adoptTitle={set?.adoptTitle ?? ''}
        label={label}
        busy={busy}
        switchOn={switchOn}
        // Sign out is never offered while a tab on that account runs there (main refuses it too).
        tabOpen={set?.tabOn(p.id) ?? false}
        onSignIn={() => set?.onSignIn(p.id)}
        onSignOut={() => { void signOut(p.id, false) }}
      />
    )
  }
  // 2.1.3-beta.25 phase 4: every provider's accounts in the one fold, Claude Code's first.
  const sets = [accounts, ...moreAccounts].filter((x): x is CardAccounts => !!x && x.profiles.length > 0)
  const summary = sets.length > 0
    ? accountsSummary(sets.flatMap((set) => set.profiles.map((p) => ({ name: p.name, mark: accountMark(accountOf(p.id, set), set.read) }))))
    : ''
  // The one line under the address: why it is not checked, and the tabs that run through it.
  // It is a warning only while it carries the Not checked words (a Not
  // reachable card says so in its pill instead).
  const notes: string[] = []
  const notChecked = !down && !m.checked
  if (notChecked) notes.push(`Not checked: ${m.lastCheck.detail ?? 'its last check failed'}`)
  if (m.inUse > 0) notes.push(m.inUse === 1 ? 'a tab runs through the helper here' : `${m.inUse} tabs run through the helper here`)
  const state = notes.join(' · ')
  // planning #498: the CLIs' versions its last Check found there.
  const clis = machineCliVersions(m)
  const pill = down
    ? <Pill tone="warn" testId="remote-machine-status" title={`It did not answer at ${when(m.lastCheck.at)}${m.lastCheck.detail ? `: ${m.lastCheck.detail}` : ''}`}>Not reachable</Pill>
    : (
        <Pill tone={m.checked ? 'ok' : 'warn'} testId="remote-machine-status" title={`${m.checked ? 'Checked' : 'Last checked'} at ${when(m.lastCheck.at)}. Session helper ${m.helperVersion}`}>
          {m.lastSeen !== undefined ? `Seen ${seenText(m.lastSeen, now)}` : m.checked ? 'Checked' : 'Not checked'}
        </Pill>
      )
  return (
    <li className="rounded-[10px] p-3 flex flex-col gap-2.5 min-w-0" style={{ background: 'var(--surface-base)', border: '1px solid var(--border-subtle)' }} data-testid="remote-machine" data-did={m.did}>
      <CardHead
        mark={m.kind}
        dim={down}
        name={m.label}
        title={m.target}
        status={pill}
        system={<SystemLine os={m.os} arch={m.arch} muted={down} testId="remote-machine-system" />}
        address={(
          <div className="flex flex-wrap gap-x-[1ch] mt-[3px] font-mono text-[11px] leading-4 min-w-0" style={{ color: 'var(--text-muted)' }} title={m.target} data-testid="remote-machine-address">
            <span className="truncate">{shortAddress(m.target)}</span>
            {m.board && <span data-testid="remote-machine-board">{'·'} {m.board}</span>}
            {down && m.lastSeen !== undefined && <span data-testid="remote-machine-seen">{'·'} Last seen {seenText(m.lastSeen, now)}</span>}
          </div>
        )}
        actions={!confirming && (
          <div className="flex items-center gap-1.5 shrink-0">
            <DialogButton variant="secondary" onClick={onCheck} disabled={busy} aria-label={`Check ${m.label}`}>Check</DialogButton>
            <DialogButton
              variant="danger"
              onClick={() => { onAsk(); setOwnConfirm(null); setConfirming('ask') }}
              disabled={busy || m.inUse > 0}
              title={m.inUse > 0 ? 'Close the tabs that run through the helper here first' : 'Remove the session helper from this machine'}
              aria-label={`Remove ${m.label}`}
            >
              Remove
            </DialogButton>
          </div>
        )}
      >
        {clis && <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }} title="As its last Check found them" data-testid="remote-machine-clis">{clis}</div>}
        {state && <div className="text-[11px] mt-1" style={{ color: notChecked ? 'var(--status-warning)' : 'var(--text-muted)' }} data-testid="remote-machine-state" data-tone={notChecked ? 'warn' : 'none'}>{state.charAt(0).toUpperCase() + state.slice(1)}</div>}
        {switchOn && m.persistentNote && <div className="text-[11px] mt-1" style={{ color: 'var(--status-warning)' }} data-testid="remote-machine-persistent">{m.persistentNote}</div>}
        {keptWhy && <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }} data-testid="remote-kept-unread">Its sessions were not listed: {keptWhy}</div>}
      </CardHead>
      {sets.length > 0 && <AccountsFold summary={summary} rows={sets.flatMap((set) => set.profiles.map((p) => rowOf(p, set)))} />}
      {ownConfirm && (
        <div role="group" aria-label={`Confirm signing out ${label}'s own sign-in`} className={CONFIRM_CLASS} style={CONFIRM_STYLE} data-testid="remote-own-signout-confirm">
          <span className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }}>{machineOwnSignOutText(label, (setOf(ownConfirm)?.nameOf ?? nameOf)(ownConfirm), hostSignInWords(setOf(ownConfirm)?.provider))}</span>
          <DialogButton variant="danger-solid" onClick={() => { void signOut(ownConfirm, true) }} disabled={busy}>Sign out {label}&apos;s own sign-in</DialogButton>
          <DialogButton variant="ghost" onClick={() => setOwnConfirm(null)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
      <KeptSessions rows={kept} switchOn={switchOn} busy={busy} onReattach={onReattach} onEnd={onEnd} />
      {confirming === 'ask' && (
        <div role="group" aria-label={`Confirm removing ${m.label}`} className={CONFIRM_CLASS} style={CONFIRM_STYLE}>
          {signingOut > 0 ? (
            <div className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }} data-testid="remote-remove-listing">
              Remove {m.name}? {signingOut === 1 ? 'This account is' : 'These accounts are'} signed in there and {signingOut === 1 ? 'is' : 'are'} signed out first:
              <ul className="list-disc my-1 ml-4">{listing.signedIn.map((x) => <li key={x.key}>{x.name}</li>)}</ul>
              {listing.own && <>{ownStaysText(listing.own, label, listing.ownCount)} </>}
              Then the session helper and its folder in ~/.aicc are deleted.
              {/* Round 1 (MINOR-2): folders the app on another computer made there stay. */}
              {listing.elsewhere > 0 && <> {elsewhereStayText(listing.elsewhere)}</>}
              {/* Round 2 (R2-1): folders that may be this computer's own, and an earlier build's for accounts it does not hold, in main's words. */}
              {listing.earlier.length > 0 && <> {earlierInstallStayText(listing.earlier)}</>}
              {listing.oldMarker.length > 0 && <> {oldMarkerStayText(listing.oldMarker.length)}</>}
            </div>
          ) : (
            <span className="text-xs flex-1 min-w-[12rem]" style={{ color: 'var(--text-primary)' }}>
              Remove the session helper from {m.name}? Its folder in ~/.aicc there is deleted.{listing.own ? ` ${ownStaysText(listing.own, label, listing.ownCount)}` : ''}{listing.elsewhere > 0 ? ` ${elsewhereStayText(listing.elsewhere)}` : ''}{listing.earlier.length > 0 ? ` ${earlierInstallStayText(listing.earlier)}` : ''}{listing.oldMarker.length > 0 ? ` ${oldMarkerStayText(listing.oldMarker.length)}` : ''}
            </span>
          )}
          <DialogButton variant="danger-solid" onClick={() => { void remove(false) }} disabled={busy}>{signingOut > 0 ? 'Sign out and remove' : 'Remove'}</DialogButton>
          <DialogButton variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
      {confirming === 'not-answering' && (
        <div role="group" aria-label={`Confirm removing ${m.label}, not reachable`} className={CONFIRM_CLASS} style={CONFIRM_STYLE} data-testid="remote-remove-not-answering">
          <span className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }}>{removeNotAnsweringText(m.name, parts)}</span>
          <DialogButton variant="danger-solid" onClick={() => { void remove(true) }} disabled={busy}>Remove anyway</DialogButton>
          <DialogButton variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
    </li>
  )
}

const CONFIRM_CLASS = 'flex items-center gap-2 flex-wrap rounded-md px-2.5 py-2'
const CONFIRM_STYLE: React.CSSProperties = { background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }

/** The question asked before anything goes to a machine, as the card of the
 *  machine being added (last in the list, "Not added yet"). */
interface Asking { token: string; target: string; label: string; details: string[] }

function AddingCard({ ask, busy, onInstall, onCancel }: { ask: Asking; busy: boolean; onInstall: () => void; onCancel: () => void }) {
  return (
    // A plain list item, as the other cards are; the question is the group.
    <li className="rounded-[10px] p-3 flex flex-col gap-2.5 min-w-0" style={{ background: 'var(--surface-base)', border: '1px dashed var(--border-strong)' }} data-testid="remote-consent">
      <CardHead
        mark="unknown"
        name={ask.label}
        title={ask.target}
        status={<Pill tone="off">Not added yet</Pill>}
        system={<div className="mt-[3px] text-xs" style={{ color: 'var(--text-muted)' }}>System not known yet</div>}
        address={<div className="mt-[3px] font-mono text-[11px] leading-4 truncate" style={{ color: 'var(--text-muted)' }} title={ask.target}>{shortAddress(ask.target)}</div>}
      />
      <div className="border-t pt-2.5 flex flex-col gap-2" style={{ borderColor: 'var(--border-subtle)' }} role="group" aria-label="Install the session helper" data-testid="remote-consent-question">
        <p className="text-[12.5px] leading-[18px]" style={{ color: 'var(--text-primary)' }}>Install the session helper on {ask.label}?</p>
        <div className="flex items-center gap-2">
          <DialogButton variant="primary" disabled={busy} onClick={onInstall}>Install</DialogButton>
          <DialogButton variant="ghost" disabled={busy} onClick={onCancel}>Cancel</DialogButton>
        </div>
        <details className="text-[11px] leading-[16.5px]" style={{ color: 'var(--text-muted)' }} data-testid="remote-consent-details">
          <summary className="cursor-pointer focus-ring rounded w-fit">Details</summary>
          <div className="mt-1.5 space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
            {ask.details.map((d) => <p key={d}>{d}</p>)}
          </div>
        </details>
      </div>
    </li>
  )
}

/** How remote tabs work: said once, beside the section's title, closed until asked. */
function RouteNote() {
  return (
    <details className="relative text-[11.5px] leading-4" data-testid="remote-route-note">
      <summary className="inline-flex items-center gap-1.5 cursor-pointer list-none py-0.5 rounded focus-ring [&::-webkit-details-marker]:hidden" style={{ color: 'var(--text-muted)' }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6" /><path d="M12 7.5v.01" strokeWidth="2.4" /></svg>
        How remote tabs work
      </summary>
      <div className="absolute z-10 left-0 top-[calc(100%+6px)] w-[min(360px,80vw)] px-3 py-2.5 rounded-[10px] border shadow-xl" style={{ background: 'var(--surface-overlay)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}>
        <ul className="list-disc pl-4 space-y-1">{REMOTE_ROUTE_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
    </details>
  )
}

const SELECT_CLASS = 'text-xs h-7 rounded-md px-2 bg-[var(--surface-base)] border border-[var(--border-strong)] text-[var(--text-primary)] disabled:opacity-40'

/** The list's toolbar (the mockup v3's): a search over names and addresses,
 *  the Kind and Status filters, the count with Clear, and the sort. */
function ListTools({ filter, onFilter, sort, onSort, shown, total }: {
  filter: MachineFilter
  onFilter: (f: MachineFilter) => void
  sort: MachineSort
  onSort: (s: MachineSort) => void
  shown: number
  total: number
}) {
  return (
    <div className="basis-full flex items-center gap-2 flex-wrap" role="group" aria-label="Filter and sort the machines" data-testid="remote-list-tools">
      <label className="relative flex-[9_1_170px] min-w-[170px] max-w-[260px] block">
        <svg className="absolute left-[9px] top-2 pointer-events-none" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ color: 'var(--text-muted)' }} aria-hidden="true"><circle cx="10.5" cy="10.5" r="7" /><path d="M16 16l5.5 5.5" /></svg>
        <input
          type="search"
          className="w-full h-7 pl-7 pr-2 text-xs rounded-md outline-none bg-[var(--surface-base)] border border-[var(--border-strong)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          placeholder="Filter by name or address"
          aria-label="Filter by name or address"
          autoComplete="off"
          spellCheck={false}
          value={filter.text}
          onChange={(e) => onFilter({ ...filter, text: e.target.value })}
          data-testid="remote-filter-search"
        />
      </label>
      <select aria-label="Kind" className={SELECT_CLASS} value={filter.family} onChange={(e) => onFilter({ ...filter, family: e.target.value as MachineFamily | 'all' })} data-testid="remote-filter-kind">
        <option value="all">All kinds</option>
        {MACHINE_FAMILIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
      <div className="inline-flex h-7 rounded-md overflow-hidden border" style={{ background: 'var(--surface-base)', borderColor: 'var(--border-strong)' }} role="group" aria-label="Status" data-testid="remote-filter-status">
        {STATUS_FILTERS.map((s, i) => {
          const on = filter.status === s.id
          // The rows' dot for each status (All has none).
          const tone: RowTone | null = s.id === 'ok' ? 'ok' : s.id === 'down' ? 'warn' : s.id === 'new' ? 'none' : null
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => onFilter({ ...filter, status: s.id as StatusFilter })}
              className={`inline-flex items-center gap-1.5 px-2.5 text-xs whitespace-nowrap focus-ring ${i > 0 ? 'border-l' : ''} ${on ? 'font-medium' : ''}`}
              style={{ borderColor: 'var(--border-subtle)', color: on ? 'var(--color-text)' : 'var(--text-secondary)', background: on ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent' }}
              data-status={s.id}
            >
              {tone && <RowDot tone={tone} />}
              {s.label}
            </button>
          )
        })}
      </div>
      <div className="flex-auto flex items-center gap-2">
        <span className="inline-flex items-center gap-2 ml-1 min-w-[126px]">
          <span className="text-[11.5px] whitespace-nowrap tabular-nums" style={{ color: 'var(--text-muted)' }} role="status" data-testid="remote-list-count">{listCountText(shown, total)}</span>
          {filtering(filter) && <button type="button" className="text-[11.5px] focus-ring rounded" style={{ color: 'var(--brand)' }} onClick={() => onFilter(NO_FILTER)} data-testid="remote-filter-clear">Clear</button>}
        </span>
        <span className="inline-flex items-center gap-2 ml-auto pl-3">
          <label className="text-[11.5px]" style={{ color: 'var(--text-muted)' }} htmlFor="remote-machines-sort">Sort</label>
          <select id="remote-machines-sort" className={SELECT_CLASS} value={sort} onChange={(e) => onSort(e.target.value as MachineSort)} data-testid="remote-sort">
            {MACHINE_SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </span>
      </div>
    </div>
  )
}

/** One card of the list, as the toolbar filters and sorts it. */
type ListCard = ListedMachine & ({ adding: false; m: RemoteMachineView } | { adding: true })

export default function RemoteMachinesSection({ active = true }: { active?: boolean }) {
  const [state, setState] = useState<RemoteMachinesState | null>(null)
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState('')
  const [consent, setConsent] = useState<Asking | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [sessions, setSessions] = useState<RemoteMachineSessions[]>([])
  const [filter, setFilter] = useState<MachineFilter>(NO_FILTER)
  const [sort, setSort] = useState<MachineSort>('seen')
  // "Seen just now" turns into the time while the page stays open.
  const [now, setNow] = useState(() => Date.now())
  const mounted = useRef(true)
  const seq = useRef(0)
  const remote = window.electronAPI?.machines?.remote
  const entries = useDetachedRemotesStore((s) => s.entries)
  const removeEntry = useDetachedRemotesStore((s) => s.remove)
  const configs = useConfigStore((s) => s.configs)
  const openSessions = useSessionStore((s) => s.sessions)
  const reattach = useLaunchSessionAction()
  // 2.1.3-beta.20 section 5: each machine's accounts (its last read, kept
  // with the account cards' in the store), and this computer's accounts.
  const hostByDid = useHostAccountsStore((s) => s.byDid)
  // 2.1.3-beta.25 plan phase 4: every provider's reads, and the registry's accounts.
  const hostByProvider = useHostAccountsStore((s) => s.byProvider)
  const providerSnapshot = useProviderAccountsStore((s) => s.snapshot)
  const registryProviders = registryHostProviders()
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const aliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountsDoor = typeof remote?.accounts === 'function'

  const refresh = useCallback(async () => {
    if (!remote) return
    const n = ++seq.current
    try {
      const next = await remote.state()
      if (mounted.current && n === seq.current) { setState(next); setNow(Date.now()) }
      // The account cards and the Switch Account list name machines from it too.
      useHostAccountsStore.getState().setMachines(next)
    } catch {
      if (mounted.current && n === seq.current) setState(null)
    }
    // 2.1.3-beta.19: the sessions each helper keeps (one list exec per machine).
    try {
      const listed = typeof remote.sessions === 'function' ? await remote.sessions() : { machines: [] }
      if (mounted.current && n === seq.current) setSessions(listed.machines)
    } catch {
      if (mounted.current && n === seq.current) setSessions([])
    }
    // 2.1.3-beta.20 section 5: each machine's accounts as its last read found them (no exec).
    try {
      if (typeof remote.accounts === 'function') useHostAccountsStore.getState().setAccounts(await remote.accounts())
    } catch { /* the rows keep what they had */ }
  }, [remote])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => { if (active) void refresh() }, [active, refresh])
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [active])
  // Leaving the page clears the last action's notice (2.1.3-beta.19 release
  // smoke: an Add's notice still sat under the card 7 minutes and other pages
  // later). The page stays mounted while another tab is in front.
  useEffect(() => { if (!active) setNotice(null) }, [active])

  const act = async (work: () => Promise<RemoteActionResult>): Promise<RemoteActionResult | null> => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await work()
      if (mounted.current) setNotice({ ok: r.ok, text: r.message })
      return r
    } catch {
      if (mounted.current) setNotice({ ok: false, text: 'The app did not answer. Try again.' })
      return null
    } finally {
      await refresh()
      if (mounted.current) setBusy(false)
    }
  }

  if (!remote || !state || !state.available) return null
  const addable = state.candidates.filter((c) => c.addable)
  const openIds = new Set(openSessions.map((s) => s.id))
  const openLabels = new Map(openSessions.map((s) => [s.id, s.customName?.trim() || s.label] as [string, string]))
  const rowsOf = (did: string): { rows: KeptRow[]; why?: string } => {
    const listed = sessions.find((x) => x.did === did)
    if (!listed) return { rows: [] }
    if (!listed.ok) return { rows: [], why: listed.why }
    return { rows: keptRows(listed.sessions, entries, configs, openIds, openLabels) }
  }
  const reattachRow = (did: string, row: KeptRow) => {
    setNotice(null)
    if (!state.switchOn) { setNotice({ ok: false, text: 'Remote sessions through the session helper are off. Turn them on in Settings, General, under Terminal, to re-attach it, or End it here.' }); return }
    const id = row.session.appSessionId
    if (!id || !row.config) return
    if (!reattach(row.config, { sessionId: id, reconnect: true, keptOn: did })) return
    removeEntry(id)
    void persistSessionState()
    setNotice({ ok: true, text: `Opened ${row.label} in a tab again.` })
  }
  const endRow = (did: string, row: KeptRow) => {
    void act(async () => {
      const r = await remote.endSession(did, row.session.sid)
      if (r.ok && row.session.appSessionId) { removeEntry(row.session.appSessionId); void persistSessionState() }
      return r
    })
  }
  const choice = addable.some((c) => c.configId === picked) ? picked : (addable[0]?.configId ?? '')

  // 2.1.3-beta.20 section 5 (frame 4): this computer's accounts on each card.
  // Final review (F-3): named by the one rule (hostAccountNamer): a row reads
  // 'Account' when it has no name, a sentence names it as Adopt's hover does.
  // Round 3 (F3-1): one this computer does not hold, as main names it.
  const rowName = hostAccountNamer(profiles, aliases, 'Account')
  const nameOf = hostAccountNamer(profiles, aliases)
  // In the order they were added, as This computer's card and Settings list them.
  const accountList = profilesInAddedOrder(profiles).map((p) => ({ id: p.id, name: rowName(p.id) }))
  const accountsOf = (m: RemoteMachineView): CardAccounts | undefined => accountsDoor
    ? {
        read: hostByDid[m.did],
        profiles: accountList,
        nameOf,
        // A tab on that account runs on this machine (Sign out waits for it; main refuses it too).
        tabOn: (profileId) => openSessions.some((s) => s.sessionType === 'ssh' && !s.shellOnly && !s.ptyExited && sessionHostAccountId(s) === profileId && sessionMachine(s, [m]) !== undefined),
        // Round 2 (R2-1): the notice host asks first, naming the folders main may adopt.
        onAdopt: () => {
          setNotice(null)
          useHostAccountsStore.getState().askAdopt({ did: m.did, machineName: machineLabel(m), profileIds: adoptableIds(hostByDid[m.did], new Set(profiles.map((p) => p.id))) })
        },
        // Round 5 (R5-3): the card's, the row's and the confirm's naming are one helper's.
        adoptTitle: adoptTitleOn(machineLabel(m), hostByDid[m.did], profiles, aliases),
        onSignIn: (profileId) => {
          setNotice(null)
          const r = openHostSignInTab(m, profileId)
          if (!r.ok) setNotice({ ok: false, text: r.why })
        },
        onSignOut: async (profileId, confirmMachineOwn) => {
          let asked = false
          await act(async () => {
            const r = await remote.accountSignOut({ did: m.did, profileId, ...(confirmMachineOwn ? { confirmMachineOwn: true } : {}) })
            // Q5: the machine's own sign-in: nothing ran, and the card asks first.
            if (r.needsConfirm === 'machine-own') { asked = true; return { ok: true, message: '' } }
            return { ok: r.ok, message: r.message }
          })
          if (asked) setNotice(null)
          return asked ? 'confirm' : 'done'
        },
      }
    : undefined
  // 2.1.3-beta.25 plan phase 4: each registry provider's accounts (Codex's) on
  // each card, with the same rows: Sign in opens its own CLI's sign-in there,
  // Sign out its own CLI's sign-out, and never while a tab on it runs there.
  const registryOf = (m: RemoteMachineView): CardAccounts[] => (accountsDoor ? registryProviders : []).map((provider) => {
    const listed = registryHostAccounts(providerSnapshot, provider)
    const read = hostByProvider[provider]?.[m.did]
    const named = registryHostNamer(listed, NOT_HELD_ACCOUNT)
    const base = accountsOf(m) as CardAccounts
    return {
      ...base,
      provider,
      read,
      profiles: listed.map((a) => ({ id: a.id, name: a.name })),
      nameOf: named,
      onAdopt: () => {
        setNotice(null)
        useHostAccountsStore.getState().askAdopt({ did: m.did, machineName: machineLabel(m), profileIds: adoptableIds(read, new Set(listed.map((a) => a.id))) })
      },
      adoptTitle: adoptTitleOn(machineLabel(m), read, listed.map((a) => ({ id: a.id, name: a.name, accountEmail: '' })), undefined),
      onSignIn: (id) => {
        setNotice(null)
        const r = openHostSignInTab(m, id, provider)
        if (!r.ok) setNotice({ ok: false, text: r.why })
      },
    }
  })

  const ask = async () => {
    if (!choice) return
    const label = state.candidates.find((c) => c.configId === choice)?.label ?? ''
    setBusy(true)
    setNotice(null)
    try {
      const r = await remote.prepare(choice)
      if (!mounted.current) return
      if (r.ok) {
        setConsent({ token: r.token, target: r.target, label: label || r.target, details: r.details })
        // The question is the machine's own card (kind not known yet, Not
        // added yet), so a Kind, Status or search filter could hide it while
        // Add waits on it: clear the filters so it is in view.
        setFilter(NO_FILTER)
      } else setNotice({ ok: false, text: r.message })
    } catch {
      if (mounted.current) setNotice({ ok: false, text: 'The app did not answer. Try again.' })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  // Every card, as the toolbar filters and sorts it: each added machine, and
  // the machine being added (always last).
  const cards: ListCard[] = state.machines.map((m) => ({
    adding: false as const, m, key: m.did, name: m.label, address: m.target, kind: m.kind, os: m.os,
    status: m.reachable ? 'ok' as const : 'down' as const, ...(m.lastSeen !== undefined ? { lastSeen: m.lastSeen } : {}),
  }))
  if (consent) cards.push({ adding: true, key: `adding:${consent.token}`, name: consent.label, address: consent.target, kind: 'unknown', os: '', status: 'new' })
  const shown = sortMachines(cards.filter((c) => matchesFilter(c, filter)), sort)

  return (
    <section aria-label="Other machines" className="rounded-xl p-4" style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }} data-testid="remote-machines">
      <div className="flex items-center gap-3 flex-wrap mb-3 min-h-[28px]">
        <h2 className="text-sm font-semibold text-text">Other machines <span className="text-[11px] font-normal ml-0.5" style={{ color: 'var(--text-muted)' }}>(preview)</span></h2>
        <RouteNote />
        <span className="flex-1" />
        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Saved SSH config to add"
            className={`${SELECT_CLASS} max-w-[250px]`}
            value={choice}
            disabled={busy || addable.length === 0 || consent !== null}
            onChange={(e) => setPicked(e.target.value)}
          >
            {state.candidates.length === 0 && <option value="">No SSH config to add</option>}
            {/* None left to add (each added already, or not addable in this preview): say so, not an empty box (text smoke #34). */}
            {state.candidates.length > 0 && addable.length === 0 && <option value="">No saved SSH config left to add: each one is added already, or cannot be added in this preview</option>}
            {state.candidates.map((c) => (
              <option key={c.configId} value={c.configId} disabled={!c.addable} title={c.why}>
                {c.label} ({c.target}){c.addable ? '' : ` - ${c.why}`}
              </option>
            ))}
          </select>
          <DialogButton variant="secondary" disabled={busy || !choice || !state.bundled.ok || consent !== null} onClick={() => { void ask() }} data-testid="remote-add">
            {busy ? 'Working...' : 'Add a machine'}
          </DialogButton>
        </div>
        {cards.length > 0 && <ListTools filter={filter} onFilter={setFilter} sort={sort} onSort={setSort} shown={shown.length} total={cards.length} />}
      </div>
      {!state.switchOn && (
        <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }} data-testid="remote-switch-off">
          Remote sessions through the session helper are off. Switch them on in Settings, General, under Terminal. A machine you add here is used once it is on.
        </p>
      )}
      {!state.bundled.ok && <p className="text-xs mb-3" style={{ color: 'var(--status-warning)' }} data-testid="remote-no-helper">{state.bundled.why}</p>}
      {/* Only while the list loaded and Add can work: otherwise the line above says why, and "No other machines yet" would not be true. */}
      {cards.length === 0 && state.bundled.ok && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="remote-empty">
          {state.candidates.length === 0
            ? 'No other machines yet. Save an SSH config that signs in with a key, then add it here.'
            : 'No other machines yet. Pick a saved SSH config and press Add a machine.'}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))' }} data-testid="remote-machine-list">
          {shown.map((c) => c.adding
            ? (
                <AddingCard
                  key={c.key}
                  ask={consent!}
                  busy={busy}
                  onInstall={() => { const t = consent!.token; setConsent(null); void act(() => remote.add(t)) }}
                  onCancel={() => setConsent(null)}
                />
              )
            : (
                <MachineCard
                  key={c.key}
                  m={c.m}
                  now={now}
                  switchOn={state.switchOn}
                  busy={busy}
                  onCheck={() => { void act(() => remote.check(c.m.did)) }}
                  onRemove={(forget) => act(() => (forget ? remote.remove(c.m.did, { forget: true }) : remote.remove(c.m.did)))}
                  onAsk={() => setNotice(null)}
                  kept={rowsOf(c.m.did).rows}
                  keptWhy={rowsOf(c.m.did).why}
                  onReattach={(row) => reattachRow(c.m.did, row)}
                  onEnd={(row) => endRow(c.m.did, row)}
                  accounts={accountsOf(c.m)}
                  moreAccounts={registryOf(c.m)}
                />
              ))}
        </ul>
      )}
      {cards.length > 0 && shown.length === 0 && <p className="text-xs text-center pt-5 pb-2.5" style={{ color: 'var(--text-muted)' }} role="status" data-testid="remote-no-match">No machines match.</p>}
      <div role="status" aria-live="polite" data-testid="remote-notice">
        {notice && <p className="text-xs mt-2" style={{ color: notice.ok ? 'var(--status-success)' : 'var(--status-danger)' }}>{notice.text}</p>}
      </div>
    </section>
  )
}
