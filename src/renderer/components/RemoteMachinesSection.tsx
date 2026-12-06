import React, { useCallback, useEffect, useRef, useState } from 'react'
import { DialogButton } from './ui/Dialog'
import { REMOTE_ROUTE_POINTS, machineCliList, remoteAiccFolder, type RemoteActionResult, type RemoteConsentAsk, type RemoteMachineSessions, type RemoteMachineView, type RemoteMachinesState } from '../../shared/remote-machines'
import { useDetachedRemotesStore } from '../stores/detachedRemotesStore'
import { useConfigStore } from '../stores/configStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useLaunchSessionAction } from '../hooks/useLaunchConfig'
import { keptRows, keptState, type KeptRow } from '../utils/keptRows'
import {
  CARD_TEXT_EDGE, Fact, Facts, HeadPill, MACHINE_CARD_CLASS, MachineHead, ROWS_LAST_PAD, ROW_CLASS, RowButton, RowDot, RowState, SessionList, SessionRow, SessionSection, SystemFact,
  machineCardStyle, useRowAccounts, type RowAccount,
} from './MachineRows'
import { LineButton, ListHeading, Segmented } from './rows/RowParts'
import { goToSession } from '../lib/goToSession'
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
import { onPasswordSaved } from '../utils/passwordSaved'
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
//
// Planning #518 step 1 (the approved mockup "machines-uniform" v4): each
// machine is a full-width card, as This computer is: its mark in relief, its
// head (its name and status, one facts line with its helper's version, Check
// and Remove), then the sessions running there, under "Running on <its
// name>", as session rows in columns. Each row says first whether a tab of
// this app shows it, names the account it runs on (its open tab's, else its
// saved config's), and offers Go to tab while its tab is open. The count
// joins the section's title; Status and Sort are segmented choices. The
// accounts fold stays as it shipped, between a card's head and its sessions,
// until step 2 takes it away.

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

/** What a kept session's row says on its second line (planning #518,
 *  section 10 item 2): the account it runs on and its kind, from its open
 *  tab, else from its saved config; with neither, that it has none (in the
 *  line's quiet colour). */
interface KeptLine { account?: RowAccount; facts: string[] }

/** The sessions running on a machine (planning #518, sections 5 to 7):
 *  under "Running on <its name>", as session rows of the shared grid, one
 *  under another on the text edge (screens S3 and S4 v2). None: no heading
 *  and no sentence, the card is its head. */
function KeptSessions({ machine, rows, lineOf, switchOn, busy, onReattach, onEnd }: {
  machine: string
  rows: KeptRow[]
  lineOf: (row: KeptRow) => KeptLine
  switchOn: boolean
  busy: boolean
  onReattach: (row: KeptRow) => void
  onEnd: (row: KeptRow) => void
}) {
  if (rows.length === 0) return null
  const heading = `Running on ${machine}`
  return (
    <SessionSection testId="remote-kept-section">
      <ListHeading level="h3" gutter="" title={heading} count={rows.length} />
      <SessionList label={heading} testId="remote-kept-sessions">
        {rows.map((r) => {
          const line = lineOf(r)
          const id = r.session.appSessionId
          return (
            <SessionRow
              key={r.session.sid}
              testId="remote-kept-session"
              idData={{ 'data-sid': r.session.sid }}
              label={r.label}
              state={{ ...keptState(r), testId: 'remote-kept-state' }}
              account={line.account}
              facts={line.facts}
              factsTestId="remote-kept-kind"
              buttons={(
                <>
                  {/* A tab of this app shows it: Go to tab (section 5). */}
                  {r.open && id && (
                    <LineButton onClick={() => goToSession(id)} disabled={busy} title="Show its tab" aria-label={`Go to tab ${r.label}`} testId="remote-kept-goto">
                      Go to tab
                    </LineButton>
                  )}
                  {!r.open && r.session.untilEnded && r.config && (
                    <LineButton
                      disabled={busy}
                      onClick={() => onReattach(r)}
                      title={switchOn ? 'Open it in a tab again' : 'Remote sessions through the session helper are off'}
                      aria-label={`Re-attach ${r.label}`}
                      testId="remote-kept-reattach"
                    >
                      Re-attach
                    </LineButton>
                  )}
                  {(!r.open || !r.session.attached) && (
                    <LineButton danger disabled={busy} onClick={() => onEnd(r)} aria-label={`End ${r.label}`} testId="remote-kept-end">End</LineButton>
                  )}
                </>
              )}
            />
          )
        })}
      </SessionList>
    </SessionSection>
  )
}

function when(ms: number): string {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return 'an unknown time'
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

/** A machine's status pill: its words, in its tone's colour. */
function Pill({ tone, title, testId, children }: { tone: 'ok' | 'warn' | 'off'; title?: string; testId?: string; children: React.ReactNode }) {
  const color = tone === 'ok' ? 'var(--status-success)' : tone === 'warn' ? 'var(--status-warning)' : 'var(--text-muted)'
  return <HeadPill color={color} title={title} testId={testId} tone={tone}>{children}</HeadPill>
}

/** A short line under a card's facts (its SSH Persistent note, why its
 *  sessions were not listed). 2.1.3-beta.30 (screens S3 and S4 v2, as
 *  approved): one spacing scale, 4 px between the head's lines and 12 px
 *  between parts; a note is a line of the head, 4 px under the facts. */
const NOTE_CLASS = 'mt-1 text-[12px] leading-5'

/** 2.1.3-beta.30 (screens S3/S4): a machine's address, small and muted
 *  beside its name. */
function MachineAddress({ target, testId = 'remote-machine-address' }: { target: string; testId?: string }) {
  return <span className="font-mono text-[11px] leading-5 truncate min-w-0" style={{ color: 'var(--text-muted)' }} title={target} data-testid={testId}>{shortAddress(target)}</span>
}

/** 2.1.3-beta.30 (screen S3): the warning triangle before a Windows card's
 *  not-kept line, the one part of the line in the warning colour. */
function WarnTriangle() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className="inline-block mr-1.5 -mt-0.5 align-middle" style={{ color: 'var(--status-warning)' }} data-testid="remote-machine-persistent-mark" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M6 1.5 11 10.5H1Z" />
      <path d="M6 5v2.5M6 9v.01" strokeLinecap="round" />
    </svg>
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

function MachineCard({ m, now, switchOn, busy, onCheck, onRemove, onAsk, kept, keptWhy, keptLine, onReattach, onEnd, accounts, moreAccounts = [] }: {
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
  /** Planning #518: what each kept session's second line says. */
  keptLine: (row: KeptRow) => KeptLine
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
  // 2.1.3-beta.30: where the app's folder is there, in that machine's words.
  const folder = remoteAiccFolder(m.kind === 'windows')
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
  // Why it is not checked, and the tabs that run through it: one fact on the
  // facts line. It is a warning only while it carries the Not checked words
  // (a Not reachable card says so in its pill instead).
  const notes: string[] = []
  const notChecked = !down && !m.checked
  if (notChecked) notes.push(`Not checked: ${m.lastCheck.detail ?? 'its last check failed'}`)
  if (m.inUse > 0) notes.push(m.inUse === 1 ? 'a tab runs through the helper here' : `${m.inUse} tabs run through the helper here`)
  const state = notes.join(' · ')
  // planning #498: the CLIs' versions its last Check found there.
  const clis = machineCliList(m)
  const pill = down
    ? <Pill tone="warn" testId="remote-machine-status" title={`It did not answer at ${when(m.lastCheck.at)}${m.lastCheck.detail ? `: ${m.lastCheck.detail}` : ''}`}>Not reachable</Pill>
    : (
        <Pill tone={m.checked ? 'ok' : 'warn'} testId="remote-machine-status" title={`${m.checked ? 'Checked' : 'Last checked'} at ${when(m.lastCheck.at)}. Session helper ${m.helperVersion}`}>
          {m.lastSeen !== undefined ? `Seen ${seenText(m.lastSeen, now)}` : m.checked ? 'Checked' : 'Not checked'}
        </Pill>
      )
  return (
    // Screens S3 and S4 v2: a card that ends with its rows keeps 8 px under the last (its 40 px row holds the rest).
    <li className={`${MACHINE_CARD_CLASS}${kept.length > 0 && !confirming ? ` ${ROWS_LAST_PAD}` : ''}`} style={machineCardStyle()} data-testid="remote-machine" data-did={m.did}>
      <MachineMark kind={m.kind} dim={down} />
      <MachineHead
        name={m.label}
        nameTitle={m.target}
        // 2.1.3-beta.30 (screens S3/S4, as the owner approved them): the
        // address small and muted beside the name, then one quiet system
        // line and one quiet line of what runs there, each on the text edge.
        status={<><MachineAddress target={m.target} /> {pill}</>}
        facts={(
          <>
            <Facts>
              <SystemFact os={m.os} arch={m.arch} muted={down} testId="remote-machine-system" archTestId="remote-machine-arch" />
              {m.board && <Fact data-testid="remote-machine-board">{m.board}</Fact>}
              {m.shell && <Fact title="The shell its ssh server starts" data-testid="remote-machine-shell">SSH shell {m.shell}</Fact>}
              {down && m.lastSeen !== undefined && <Fact data-testid="remote-machine-seen">Last seen {seenText(m.lastSeen, now)}</Fact>}
            </Facts>
            <Facts>
              {clis.length > 0 && (
                <Fact group title="As its last Check found them" data-testid="remote-machine-clis">
                  {clis.map((c) => <span key={c} className="machine-fact" title="As its last Check found them">{c}</span>)}
                </Fact>
              )}
              {/* Section 9 item 7: its helper's version, as This computer's card says its own. */}
              <Fact title="The session helper on this machine" data-testid="remote-machine-helper">
                <span>Helper <span style={down ? undefined : { color: 'var(--text-primary)' }}>{m.helperVersion}</span></span>
              </Fact>
              {state && (
                <Fact style={{ color: notChecked ? 'var(--status-warning)' : 'var(--text-muted)' }} data-testid="remote-machine-state" data-tone={notChecked ? 'warn' : 'none'}>
                  {state.charAt(0).toUpperCase() + state.slice(1)}
                </Fact>
              )}
            </Facts>
          </>
        )}
        actions={!confirming && (
          <>
            <LineButton onClick={onCheck} disabled={busy} aria-label={`Check ${m.label}`}>Check</LineButton>
            <LineButton
              danger
              onClick={() => { onAsk(); setOwnConfirm(null); setConfirming('ask') }}
              disabled={busy || m.inUse > 0}
              title={m.inUse > 0 ? 'Close the tabs that run through the helper here first' : 'Remove the session helper from this machine'}
              aria-label={`Remove ${m.label}`}
            >
              Remove
            </LineButton>
          </>
        )}
      >
        {switchOn && m.persistentNote && (
          // 2.1.3-beta.30 (screen S3 v2, as approved): a Windows card's line is
          // quiet text; its not-kept line is the short sentence after a
          // triangle in the warning colour, with the rest as its title and
          // for a screen reader. Any other card's line is a warning, as before.
          <p
            className={NOTE_CLASS}
            style={{ color: m.kind === 'windows' || m.persistentTone === 'none' ? 'var(--text-muted)' : 'var(--status-warning)' }}
            title={m.persistentMore}
            data-testid="remote-machine-persistent"
            data-tone={m.persistentTone ?? 'warn'}
          >
            {m.kind === 'windows' && m.persistentTone !== 'none' && <WarnTriangle />}
            <span>{m.persistentNote}</span>
            {m.persistentMore && <span className="sr-only">{` ${m.persistentMore}`}</span>}
          </p>
        )}
        {switchOn && m.wslNote && <p className={NOTE_CLASS} style={{ color: 'var(--text-muted)' }} data-testid="remote-machine-wsl">{m.wslNote}</p>}
        {switchOn && m.noCliNote && <p className={NOTE_CLASS} style={{ color: 'var(--text-muted)' }} data-testid="remote-machine-no-cli">{m.noCliNote}</p>}
        {switchOn && m.noClaudeNote && <p className={NOTE_CLASS} style={{ color: 'var(--text-muted)' }} data-testid="remote-machine-no-claude">{m.noClaudeNote}</p>}
        {keptWhy && <p className={NOTE_CLASS} style={{ color: 'var(--text-muted)' }} data-testid="remote-kept-unread">Its sessions were not listed: {keptWhy}</p>}
      </MachineHead>
      {/* Planning #518 step 1: the accounts fold stays as it shipped, a stopgap until step 2. */}
      {/* 2.1.3-beta.30 (screens S3 and S4 v2): a part of the card, 12 px under the one before it, on the text edge. */}
      {sets.length > 0 && <div className={`mt-3 ${CARD_TEXT_EDGE}`}><AccountsFold summary={summary} rows={sets.flatMap((set) => set.profiles.map((p) => rowOf(p, set)))} /></div>}
      {ownConfirm && (
        <div role="group" aria-label={`Confirm signing out ${label}'s own sign-in`} className={`${CONFIRM_CLASS} ${CARD_QUESTION_PLACE}`} style={CONFIRM_STYLE} data-testid="remote-own-signout-confirm">
          <span className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }}>{machineOwnSignOutText(label, (setOf(ownConfirm)?.nameOf ?? nameOf)(ownConfirm), hostSignInWords(setOf(ownConfirm)?.provider))}</span>
          <DialogButton variant="danger-solid" onClick={() => { void signOut(ownConfirm, true) }} disabled={busy}>Sign out {label}&apos;s own sign-in</DialogButton>
          <DialogButton variant="ghost" onClick={() => setOwnConfirm(null)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
      <KeptSessions machine={m.label} rows={kept} lineOf={keptLine} switchOn={switchOn} busy={busy} onReattach={onReattach} onEnd={onEnd} />
      {confirming === 'ask' && (
        <div role="group" aria-label={`Confirm removing ${m.label}`} className={`${CONFIRM_CLASS} ${CARD_QUESTION_PLACE}`} style={CONFIRM_STYLE}>
          {signingOut > 0 ? (
            <div className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }} data-testid="remote-remove-listing">
              Remove {m.name}? {signingOut === 1 ? 'This account is' : 'These accounts are'} signed in there and {signingOut === 1 ? 'is' : 'are'} signed out first:
              <ul className="list-disc my-1 ml-4">{listing.signedIn.map((x) => <li key={x.key}>{x.name}</li>)}</ul>
              {listing.own && <>{ownStaysText(listing.own, label, listing.ownCount)} </>}
              Then the session helper and its folder in {folder} are deleted.
              {/* Round 1 (MINOR-2): folders the app on another computer made there stay. */}
              {listing.elsewhere > 0 && <> {elsewhereStayText(listing.elsewhere)}</>}
              {/* Round 2 (R2-1): folders that may be this computer's own, and an earlier build's for accounts it does not hold, in main's words. */}
              {listing.earlier.length > 0 && <> {earlierInstallStayText(listing.earlier)}</>}
              {listing.oldMarker.length > 0 && <> {oldMarkerStayText(listing.oldMarker.length)}</>}
            </div>
          ) : (
            <span className="text-xs flex-1 min-w-[12rem]" style={{ color: 'var(--text-primary)' }}>
              Remove the session helper from {m.name}? Its folder in {folder} there is deleted.{listing.own ? ` ${ownStaysText(listing.own, label, listing.ownCount)}` : ''}{listing.elsewhere > 0 ? ` ${elsewhereStayText(listing.elsewhere)}` : ''}{listing.earlier.length > 0 ? ` ${earlierInstallStayText(listing.earlier)}` : ''}{listing.oldMarker.length > 0 ? ` ${oldMarkerStayText(listing.oldMarker.length)}` : ''}
            </span>
          )}
          <DialogButton variant="danger-solid" onClick={() => { void remove(false) }} disabled={busy}>{signingOut > 0 ? 'Sign out and remove' : 'Remove'}</DialogButton>
          <DialogButton variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
      {confirming === 'not-answering' && (
        <div role="group" aria-label={`Confirm removing ${m.label}, not reachable`} className={`${CONFIRM_CLASS} ${CARD_QUESTION_PLACE}`} style={CONFIRM_STYLE} data-testid="remote-remove-not-answering">
          <span className="text-xs flex-1 min-w-[12rem] leading-[1.45]" style={{ color: 'var(--text-primary)' }}>{removeNotAnsweringText(m.name, parts, folder)}</span>
          <DialogButton variant="danger-solid" onClick={() => { void remove(true) }} disabled={busy}>Remove anyway</DialogButton>
          <DialogButton variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>Keep it</DialogButton>
        </div>
      )}
    </li>
  )
}

const CONFIRM_CLASS = 'flex items-center gap-2 flex-wrap rounded-md px-2.5 py-2'
const CONFIRM_STYLE: React.CSSProperties = { background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }
/** Planning #518 (section 5): a question about the whole machine sits at the
 *  foot of its card, on the text edge. */
const CARD_QUESTION_PLACE = 'mt-3 ml-14'

/** The question asked before anything goes to a machine, as the card of the
 *  machine being added (last in the list, "Not added yet"). */
/** 2.1.3-beta.30 (plan C12, screen S4): a question for a Windows machine
 *  carries its own lines (`lead`) and its system line before a probe
 *  (`systemNote`); one asked again says what the probe read (`seen`) and why
 *  (`again`). */
type Asking = Omit<RemoteConsentAsk, 'ok'> & { label: string }

function AddingCard({ ask, busy, onInstall, onCancel }: { ask: Asking; busy: boolean; onInstall: () => void; onCancel: () => void }) {
  return (
    // A plain list item, as the other cards are; the question is the group.
    // Planning #518: the same card with a dashed border, the question under its head.
    <li className={MACHINE_CARD_CLASS} style={machineCardStyle(true)} data-testid="remote-consent">
      <MachineMark kind={ask.seen?.kind ?? 'unknown'} />
      <MachineHead
        name={ask.label}
        nameTitle={ask.target}
        status={<><MachineAddress target={ask.target} testId="remote-consent-address" /> <Pill tone="off">Not added yet</Pill></>}
        facts={(
          <Facts>
            {ask.seen
              ? <SystemFact os={ask.seen.os} arch={ask.seen.arch} testId="remote-consent-system" />
              : <Fact data-testid="remote-consent-system">{ask.systemNote ?? 'System not known yet'}</Fact>}
          </Facts>
        )}
      />
      {/* 2.1.3-beta.30 (screen S4 v2, as approved): the question is a part of
          the card, 12 px under its head on the text edge. The sentence why
          (asked again), the question and its lines are one group, 4 px
          apart; the buttons 12 px under it; Details 12 px under them. */}
      <div className={`mt-3 ${CARD_TEXT_EDGE}`} role="group" aria-label="Install the session helper" data-testid="remote-consent-question">
        <div className="flex flex-col gap-1" data-testid="remote-consent-text">
          {ask.again && <p className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} data-testid="remote-consent-again">{ask.again}</p>}
          <p className="text-[12px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} data-testid="remote-consent-ask">Install the session helper on {ask.label}?</p>
          {ask.lead?.map((l) => <p key={l} className="text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="remote-consent-lead">{l}</p>)}
        </div>
        <div className="mt-3 flex items-center gap-2" data-testid="remote-consent-buttons">
          <DialogButton variant="primary" disabled={busy} onClick={onInstall}>Install</DialogButton>
          <DialogButton variant="ghost" disabled={busy} onClick={onCancel}>Cancel</DialogButton>
        </div>
        <details className="mt-3 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="remote-consent-details">
          <summary className="cursor-pointer focus-ring rounded w-fit">Details</summary>
          <div className="mt-1 space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
            {ask.details.map((d) => <p key={d}>{withPath(d)}</p>)}
          </div>
        </details>
      </div>
    </li>
  )
}

/** A Details line, with the Windows folder's name in the mono face the
 *  approved page gives a path. */
function withPath(line: string): React.ReactNode {
  const path = 'AppData\\Local'
  const at = line.indexOf(path)
  if (at < 0) return line
  return <>{line.slice(0, at)}<span className="font-mono text-[11px]" data-testid="remote-consent-path">{path}</span>{line.slice(at + path.length)}</>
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

const SELECT_CLASS = 'text-[12px] h-7 rounded-[6px] px-2 bg-[var(--surface-base)] border border-[var(--border-strong)] text-[var(--text-primary)] disabled:opacity-40'

/** The list's toolbar (the mockup v3's; planning #518, section 5): a search
 *  over names and addresses, the Kind select, and Status and Sort as the
 *  Accounts page's segmented choices. The count and Clear sit by the
 *  section's title. */
function ListTools({ filter, onFilter, sort, onSort }: {
  filter: MachineFilter
  onFilter: (f: MachineFilter) => void
  sort: MachineSort
  onSort: (s: MachineSort) => void
}) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap mb-3" role="group" aria-label="Filter and sort the machines" data-testid="remote-list-tools">
      <label className="relative flex-[100_1_170px] min-w-[170px] max-w-[260px] block">
        <svg className="absolute left-[9px] top-2 pointer-events-none" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ color: 'var(--text-muted)' }} aria-hidden="true"><circle cx="10.5" cy="10.5" r="7" /><path d="M16 16l5.5 5.5" /></svg>
        <input
          type="search"
          className="w-full h-7 pl-7 pr-2 text-[12px] rounded-[6px] outline-none bg-[var(--surface-base)] border border-[var(--border-strong)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          placeholder="Filter by name or address"
          aria-label="Filter by name or address"
          autoComplete="off"
          spellCheck={false}
          value={filter.text}
          onChange={(e) => onFilter({ ...filter, text: e.target.value })}
          data-testid="remote-filter-search"
        />
      </label>
      <select aria-label="Kind" className={`${SELECT_CLASS} w-[104px]`} value={filter.family} onChange={(e) => onFilter({ ...filter, family: e.target.value as MachineFamily | 'all' })} data-testid="remote-filter-kind">
        <option value="all">All kinds</option>
        {MACHINE_FAMILIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
      <Segmented<StatusFilter>
        label="Status"
        value={filter.status}
        onChange={(status) => onFilter({ ...filter, status })}
        testId="remote-filter-status"
        options={STATUS_FILTERS.map((x) => {
          // The rows' dot for each status (All has none).
          const tone: RowTone | null = x.id === 'ok' ? 'ok' : x.id === 'down' ? 'warn' : x.id === 'new' ? 'none' : null
          return { value: x.id, label: x.label, ...(tone ? { lead: <RowDot tone={tone} /> } : {}) }
        })}
      />
      <span className="flex-1" />
      <Segmented<MachineSort>
        label="Sort"
        showLabel
        value={sort}
        onChange={onSort}
        testId="remote-sort"
        options={MACHINE_SORTS.map((x) => ({ value: x.id, label: x.label }))}
      />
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
  // Planning #518: a kept session's row names the account it runs on, as the Accounts page does.
  const accountOf = useRowAccounts()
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
  // 2.1.3-beta.30 (lane L8 part 2, item F): a password saved while the page is
  // in front (a config edited beside it) changes what its Add list can add, so
  // it is read again then, without leaving the page.
  useEffect(() => (active ? onPasswordSaved(() => { void refresh() }) : undefined), [active, refresh])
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
  const openById = new Map(openSessions.map((s) => [s.id, s] as [string, Session]))
  // Planning #518 (section 10 item 2): a kept session's account and kind come
  // from its open tab, else from its paired config; a shell-only one runs no
  // CLI and on no account. With neither, its line says so, in the quiet colour.
  const keptLine = (row: KeptRow): KeptLine => {
    const id = row.session.appSessionId
    const from: Pick<Session, 'provider' | 'profileId' | 'providerAccountId' | 'shellOnly'> | undefined = (id ? openById.get(id) : undefined) ?? row.config
    if (!from) return { facts: ['No saved config'] }
    if (from.shellOnly) return { facts: ['Terminal'] }
    const provider: ProviderId = from.provider ?? HOST_PROVIDER
    return { account: accountOf(provider, sessionHostAccountId({ ...from, provider })), facts: [PROVIDER_NAMES[provider]] }
  }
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
        const { ok: _ok, ...asked } = r
        setConsent({ ...asked, label: label || r.target })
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
    // Planning #518 (section 9 item 2): no raised section; its title stands on
    // the page, its machines are cards like This computer's.
    <section aria-label="Other machines" className="mt-6" data-testid="remote-machines">
      <div className="flex items-center gap-3 flex-wrap mb-2 min-h-[28px]">
        <h2 className="text-[14px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }}>Other machines</h2>
        {/* Section 6: the count joins the title ("Other machines 3 · preview"), "3 of 12" while a filter hides some. */}
        {cards.length > 0 && (
          <span className="-ml-1 text-[11px] leading-5 tabular-nums" style={{ color: 'var(--text-muted)' }} role="status" data-testid="remote-list-count">
            {listCountText(shown.length, cards.length)}<span className="sr-only"> machines</span>
          </span>
        )}
        <span className={`${cards.length > 0 ? '-ml-2' : '-ml-1'} mr-1 text-[11px] leading-5`} style={{ color: 'var(--text-muted)' }}>{cards.length > 0 ? '· preview' : 'preview'}</span>
        {cards.length > 0 && filtering(filter) && (
          <button type="button" className="-ml-2 text-[12px] leading-5 font-medium focus-ring rounded" style={{ color: 'var(--brand)' }} onClick={() => setFilter(NO_FILTER)} data-testid="remote-filter-clear">Clear</button>
        )}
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
          <LineButton disabled={busy || !choice || !state.bundled.ok || consent !== null} onClick={() => { void ask() }} testId="remote-add">
            {busy ? 'Working...' : 'Add a machine'}
          </LineButton>
        </div>
      </div>
      {cards.length > 0 && <ListTools filter={filter} onFilter={setFilter} sort={sort} onSort={setSort} />}
      {!state.switchOn && (
        <p className="text-[12px] leading-5 mb-3" style={{ color: 'var(--text-secondary)' }} data-testid="remote-switch-off">
          Remote sessions through the session helper are off. Switch them on in Settings, General, under Terminal. A machine you add here is used once it is on.
        </p>
      )}
      {!state.bundled.ok && <p className="text-[12px] leading-5 mb-3" style={{ color: 'var(--status-warning)' }} data-testid="remote-no-helper">{state.bundled.why}</p>}
      {/* Only while the list loaded and Add can work: otherwise the line above says why, and "No other machines yet" would not be true. */}
      {cards.length === 0 && state.bundled.ok && (
        <p className="text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="remote-empty">
          {state.candidates.length === 0
            ? 'No other machines yet. Save an SSH config that signs in with a key, then add it here.'
            : 'No other machines yet. Pick a saved SSH config and press Add a machine.'}
        </p>
      )}
      {shown.length > 0 && (
        // Section 9 item 6: cards stack full width, 10 px apart.
        <ul className="flex flex-col gap-2.5" data-testid="remote-machine-list">
          {shown.map((c) => c.adding
            ? (
                <AddingCard
                  key={c.key}
                  ask={consent!}
                  busy={busy}
                  onInstall={() => {
                    const t = consent!.token
                    const label = consent!.label
                    setConsent(null)
                    // 2.1.3-beta.30 (plan C12, screen S4): a machine of the other system is asked again, on its card, with its own files.
                    void act(() => remote.add(t)).then((r) => {
                      if (!r?.again || !mounted.current) return
                      const { ok: _ok, ...asked } = r.again
                      setConsent({ ...asked, label })
                      setNotice(null)
                    })
                  }}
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
                  keptLine={keptLine}
                  onReattach={(row) => reattachRow(c.m.did, row)}
                  onEnd={(row) => endRow(c.m.did, row)}
                  accounts={accountsOf(c.m)}
                  moreAccounts={registryOf(c.m)}
                />
              ))}
        </ul>
      )}
      {cards.length > 0 && shown.length === 0 && <p className="text-[12px] leading-5 text-center pt-5 pb-2.5" style={{ color: 'var(--text-muted)' }} role="status" data-testid="remote-no-match">No machines match.</p>}
      <div role="status" aria-live="polite" data-testid="remote-notice">
        {notice && <p className="text-[12px] leading-5 mt-2" style={{ color: notice.ok ? 'var(--status-success)' : 'var(--status-danger)' }}>{notice.text}</p>}
      </div>
    </section>
  )
}
