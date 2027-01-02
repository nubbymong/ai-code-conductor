// src/renderer/utils/accountChip.ts
//
// P3.6 (row 7's migration, row 20): what an account chip shows, from the
// account's identity.
//
// Claude's chips (the strip, the sidebar card, the session header, the launch
// picker and the Left running list) found their colour in the email-keyed
// overrides setting. The account list mirrors each Claude profile to an
// identity and carries that override into the identity's colour when it does
// (the reconcile's legacy snapshot: override, else the profile's own key, else
// the email's colour), and the identity editor keeps the override in step
// with the identity. So a chip that can name the identity reads its colour
// there, and one that cannot keeps the override path unchanged:
//   - no account list yet (it has not arrived, or cannot be read);
//   - a profile the list does not mirror yet (a partial registry);
//   - an email no profile has, or one that two profiles share (design 19: an
//     email-keyed value migrates only when the email resolves uniquely to
//     exactly one Claude profile; an ambiguous one never selects an account).
// Nothing here writes or removes an override. The setting stays exactly as it
// was, which is the way back: without the list, or after a downgrade, every
// chip reads it as before.
//
// The multi-account footer's plain Claude pill keeps its own approved rule
// (usage track MP5: a pill of Claude Code sessions alone takes its name and
// colour from the email, aliases and overrides included); the identity holds
// the same colour while the two are kept in step.
import type { AccountsSnapshot, AccountView, ProviderId } from '../../shared/providers'
import { isIdentityColourKey } from '../../shared/providers'
import type { IdentityColorKey } from '../../shared/identity-colors'
import type { AccountProfile } from '../../shared/account-types'
import { canonicaliseEmail, middleTruncateEmail, resolveAccountColourKey, resolveAccountNameByEmail } from '../../shared/account-chip-color'
import type { HostMachineAccounts, HostSignInState } from '../../shared/host-accounts'
import type { CapState, CapTone } from '../components/ui/Cap'
import { hostAccountsIn, machineLabel, sessionMachine, type HostMachineRef } from './hostAccounts'
import { sessionHostAccountId, signsInByRegistry } from './hostProviderAccounts'
import { sshMappedProfileId } from './sessionLaunch'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { tryGetRendererProvider } from '../providers/core'

/** What a chip's colour is read from. */
export interface ChipSources {
  profiles: ReadonlyArray<Pick<AccountProfile, 'id' | 'accountEmail'>>
  snapshot: AccountsSnapshot | null
  /** The email-keyed Claude colour overrides (settings). */
  overrides: Record<string, IdentityColorKey> | undefined
}

/** The one Claude profile with this email; none when no profile, or more
 *  than one, has it. */
export function uniqueProfileForEmail<P extends Pick<AccountProfile, 'accountEmail'>>(email: string, profiles: ReadonlyArray<P>): P | undefined {
  const canon = canonicaliseEmail(email)
  if (!canon) return undefined
  const matches = profiles.filter((p) => typeof p.accountEmail === 'string' && p.accountEmail !== '' && canonicaliseEmail(p.accountEmail) === canon)
  return matches.length === 1 ? matches[0] : undefined
}

/** An account's identity colour, when the identity has one in the palette. */
export function identityColourOf(snapshot: AccountsSnapshot | null, account: Pick<AccountView, 'identityId'> | undefined): IdentityColorKey | undefined {
  if (!snapshot || !account) return undefined
  const identity = snapshot.identities.find((i) => i.id === account.identityId)
  return identity && isIdentityColourKey(identity.colourKey) ? (identity.colourKey as IdentityColorKey) : undefined
}

/** The registry account mirroring one of a provider's own accounts (a
 *  Claude profile), unless it is archived. */
function mirroredAccount(snapshot: AccountsSnapshot | null, providerId: ProviderId, legacyId: string): AccountView | undefined {
  return snapshot?.accounts.find((a) => a.providerId === providerId && a.legacyId === legacyId && a.lifecycle !== 'archived')
}

/** 2.1.3-beta.44: what the account a session's model menu is for is served (registryForAccount): the account its
 *  profile names (here, or in that account's folder on a machine), else the one it is counted under. */
export function sessionServedModels(
  providerId: ProviderId,
  session: { profileId?: string; providerAccountId?: string; sessionType?: 'local' | 'ssh' },
  snapshot: AccountsSnapshot | null,
): AccountView['servedModels'] {
  const profile = session.profileId ? mirroredAccount(snapshot, providerId, session.profileId) : undefined
  return (profile ?? sessionCountedAccount({ ...session, provider: providerId }, snapshot))?.servedModels
}

/** The identity colour of the Claude account mirroring this profile, or
 *  none (no list, or the profile is not mirrored). */
export function claudeProfileIdentityColour(profileId: string, snapshot: AccountsSnapshot | null): IdentityColorKey | undefined {
  return identityColourOf(snapshot, mirroredAccount(snapshot, 'claude', profileId))
}

/**
 * The colour KEY of a chip that names a Claude account by its email (the
 * session's live account, a remote session's reported one, a Remote
 * Resumable entry's): the identity of the one profile with that email, else
 * resolveAccountColourKey as before (the override, else `fallback`, else
 * mauve).
 */
export function chipColourKeyForEmail(email: string | undefined, sources: ChipSources, fallback: IdentityColorKey | undefined): IdentityColorKey {
  if (email) {
    const profile = uniqueProfileForEmail(email, sources.profiles)
    const fromIdentity = profile ? claudeProfileIdentityColour(profile.id, sources.snapshot) : undefined
    if (fromIdentity) return fromIdentity
  }
  return resolveAccountColourKey(email, sources.overrides, fallback)
}

/**
 * The registry account a session of an account-attributed provider (one
 * whose sessions each run under a registry account: Codex) runs under: the
 * one it names, else that provider's default. The rule the footer and the
 * strip's billing line read (usage track MP5, MP6). Never an account of
 * another provider, nor an archived default.
 *
 * 2.1.3-beta.25 plan phase 2: a session on another
 * machine (`sessionType` 'ssh') is billed by no account of this computer. It
 * runs on the account its record names, signed in on that machine (or on the
 * machine's own sign-in), and this computer reads no allowance for it here,
 * so it has none to name. Its chip is providerAccountChip's
 * (machineSessionAccount). A caller that names no `sessionType` asks about a
 * session on this computer, as before.
 */
export function sessionProviderAccount(
  session: { provider?: ProviderId; providerAccountId?: string; sessionType?: 'local' | 'ssh' },
  snapshot: AccountsSnapshot | null,
): AccountView | undefined {
  const providerId = session.provider
  if (!snapshot || !providerId) return undefined
  if (session.sessionType === 'ssh') return undefined
  return session.providerAccountId
    ? snapshot.accounts.find((a) => a.id === session.providerAccountId && a.providerId === providerId)
    : snapshot.accounts.find((a) => a.providerId === providerId && a.isProviderDefault && a.lifecycle !== 'archived')
}

/**
 * 2.1.3-beta.42 (PARI42 PR 5, D37): the account a session is COUNTED under in the footer, one rule for the sessions of every
 * account-attributed provider, here and on a machine. A session here runs under the account it names, else its provider's default
 * (sessionProviderAccount). A session on another machine runs on the account its record names, in whose own folder there it runs
 * (machineSessionAccount), as a Claude Code session there is counted under the account its email names; one that names none runs on
 * the machine's own sign-in, which is no account of this computer, so it is counted under none (as a Claude Code session with no
 * email), never the default's.
 */
export function sessionCountedAccount(
  session: { provider?: ProviderId; providerAccountId?: string; sessionType?: 'local' | 'ssh' },
  snapshot: AccountsSnapshot | null,
): AccountView | undefined {
  return session.sessionType === 'ssh' ? machineSessionAccount(session, snapshot) : sessionProviderAccount(session, snapshot)
}

/** What a chip for a registry account shows. */
export interface ProviderAccountChip {
  accountId: string
  /** The footer's label rule (accountDisplayName): the identity's name, else
   *  the account's label; this computer's own sign-in named for what it is. */
  name: string
  colourKey: IdentityColorKey
  /** The account's own label (an email, or a key's name) for the tooltip. */
  title: string
}

/** The registry account a session on another machine runs on (2.1.3-beta.25
 *  plan phases 4 and 5): the one its record names, of its
 *  provider, whose own folder there it runs in. Never the provider default
 *  (a record that names none runs on the machine's own sign-in), nor this
 *  computer's own sign-in, which no machine signs in. */
function machineSessionAccount(
  session: { provider?: ProviderId; providerAccountId?: string },
  snapshot: AccountsSnapshot | null,
): AccountView | undefined {
  if (!snapshot || !session.provider || !session.providerAccountId) return undefined
  return snapshot.accounts.find((a) => a.id === session.providerAccountId && a.providerId === session.provider && !a.external)
}

/** Whether a session's account is told by its email (its accounts are account
 *  profiles: Claude Code), not by a registry account of its own. */
function namedByEmail(session: { provider?: ProviderId }): boolean {
  return !!tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)?.accountProfiles
}

/** The chip of a session that runs under a registry account (Codex): its
 *  account's identity name and colour. Null for a session of the provider
 *  whose chips go by email (Claude Code), a terminal-only tab, or when the
 *  account list cannot name the account.
 *
 *  2.1.3-beta.25 plan phase 5 fix round 1 (the phase 4 leftover): a session
 *  on another machine runs on the account its record names, in that
 *  account's folder there (machineSessionAccount), so it carries that
 *  account's chip, its title the email Codex there is signed in as
 *  (`accountEmail`, read at each start on that machine) when one was read.
 *  One that names none runs on the machine's own sign-in: no chip here (the
 *  strip names it by that email). Its billing line still reads no account of
 *  this computer (sessionProviderAccount). */
export function providerAccountChip(
  session: { provider?: ProviderId; providerAccountId?: string; shellOnly?: boolean; sessionType?: 'local' | 'ssh'; accountEmail?: string },
  snapshot: AccountsSnapshot | null,
  displayName: (snapshot: AccountsSnapshot | null, account: AccountView) => string,
): ProviderAccountChip | null {
  if (session.shellOnly || namedByEmail(session)) return null
  const onMachine = session.sessionType === 'ssh'
  const account = onMachine ? machineSessionAccount(session, snapshot) : sessionProviderAccount(session, snapshot)
  if (!account) return null
  const name = displayName(snapshot, account)
  const machineEmail = onMachine ? session.accountEmail?.trim() : undefined
  return { accountId: account.id, name, colourKey: identityColourOf(snapshot, account) ?? 'mauve', title: machineEmail || account.providerLabel?.trim() || name }
}

/**
 * The colour KEY of a chip for a Claude profile known by its id (the launch
 * picker): that profile's own identity, else its override, else its own key,
 * else mauve (as before).
 */
export function chipColourKeyForProfile(
  profile: Pick<AccountProfile, 'id' | 'accountEmail' | 'colourKey'> | undefined,
  sources: Pick<ChipSources, 'snapshot' | 'overrides'>,
): IdentityColorKey {
  const fromIdentity = profile ? claudeProfileIdentityColour(profile.id, sources.snapshot) : undefined
  if (fromIdentity) return fromIdentity
  return resolveAccountColourKey(profile?.accountEmail, sources.overrides, profile?.colourKey)
}

// -- Who is signed in, where the session runs (2.1.3-beta.42, PARI42 PR 5, D7, D16) ------------------------------------------
//
// The header's CLI part and the session menu say whether the session's CLI is signed in. A session here is judged by this
// computer's own state of its account. A session on another machine is judged by THAT MACHINE's last read of its accounts (the
// state the Machines and Accounts pages draw), never by this computer's: an account signed out here and signed in there is a
// session that works, and the reverse is one that does not. One rule for both assistants, here and there, header and menu.

/** What a session's CLI sign-in reads as. The first seven are this computer's own words (the account stores give them); the last
 *  two are the machine's: the account's folder there is signed in as someone else, and a machine that was not read, did not
 *  answer or is not known. */
export type CliSignInKind =
  | 'signed-in' | 'signed-out' | 'expired' | 'error' | 'unknown' | 'pending' | 'not-checked'
  | 'other-account' | 'not-read'

/** Where a state was read: on this computer, or on the machine the session runs on (named when it is known). */
export interface CliSignIn {
  kind: CliSignInKind
  place: 'here' | 'machine'
  /** The machine's short name, for a hover; absent for a state read here or for a machine this computer does not know. */
  machine?: string
}

/** What a machine's read says of a sign-in, in the words of CliSignInKind. */
const MACHINE_READ_KIND: Readonly<Record<HostSignInState, CliSignInKind>> = Object.freeze({
  'signed-in-here': 'signed-in',
  'machine-own': 'signed-in',
  'not-signed-in': 'signed-out',
  'someone-else': 'other-account',
  'not-read': 'not-read',
})

/** The machines' state the rule reads: the added machines (hostAccountsStore.machines) and each one's last read of each provider's
 *  accounts (hostAccountsStore.byProvider). */
export interface CliSignInMachines {
  machines: ReadonlyArray<HostMachineRef>
  byProvider: Readonly<Record<string, Readonly<Record<string, HostMachineAccounts>>>>
  /** The machines were read once this run (absent: they were). */
  loaded?: boolean
}

/** What of a session the rule needs. */
export interface CliSignInSession {
  provider?: ProviderId
  profileId?: string
  providerAccountId?: string
  sessionType?: 'local' | 'ssh'
  sshConfig?: { host: string; port: number; username: string }
  remoteDid?: string
  /** The account the tab's start read on its machine; used only where the tab runs on the machine's own sign-in. */
  accountEmail?: string
  /** Main's word of where an account tab runs there: its account's own folder, or the machine's own sign-in (PARI42 PR 8). Absent
   *  (nothing told yet): inferred from the read (machineKind). */
  accountBinding?: 'own' | 'folder'
  /** 2.1.3-beta.44: main's word that the start runs on the account's setup token. */
  tokenSignIn?: boolean
}

/** One machine's last read, for the account a tab is on (`accountId`, as its provider names it: sessionHostAccountId) or, with none
 *  named, for the machine's own sign-in. A machine that did not answer reads Not read for everything. The machine's own sign-in is
 *  signed in with credentials there; it names an account and holds none: signed out; nothing of it found is not proof of a sign-out
 *  (a sign-in that names no one, an API key, reads as nothing), so it reads Not read. A tab that named an address, on the machine's
 *  own sign-in that is signed in as another address now, is on Other account.
 *
 *  An account tab whose session runs on the machine's own sign-in (its account read machine-own there) reads not signed in once a
 *  /login in the session made the machine's own sign-in another address: its own folder never held a sign-in. A tab that read an
 *  address there (`tabEmail`: its start's, or the sign-in's it moved to) is judged by the machine's own sign-in as the one with no
 *  account is, when its provider's accounts take it (`takesOwn`); a tab that read none started nothing there, and its account's own
 *  state stands.
 *
 *  Main tells the header the start's binding (PARI42 PR 8), which the above infers only when it is not told: a tab on the machine's
 *  own sign-in is judged by that one whatever its folder says, and a tab on its own folder by the folder alone. A folder signed in
 *  as the account the tab is on (it took it at a /login in the session) is signed in, as a local tab is after one. */
function machineKind(read: HostMachineAccounts | undefined, accountId: string | undefined, tabEmail: string | undefined, takesOwn: boolean, binding: 'own' | 'folder' | undefined): CliSignInKind {
  if (!read || !read.ok) return 'not-read'
  if (accountId !== undefined) {
    const a = read.accounts.find((x) => x.profileId === accountId)
    if (!a) return 'not-read'
    const onOwn = binding === 'own' || (binding === undefined && a.state === 'not-signed-in' && takesOwn)
    if (onOwn && tabEmail) {
      const own = read.own
      if (!own?.credentials) return 'signed-out'
      return own.identity && canonicaliseEmail(tabEmail) !== canonicaliseEmail(own.identity) ? 'other-account' : 'signed-in'
    }
    const identity = a.facts?.identity
    if (binding === 'folder' && a.state === 'someone-else' && tabEmail && identity && canonicaliseEmail(identity) === canonicaliseEmail(tabEmail)) return 'signed-in'
    return MACHINE_READ_KIND[a.state]
  }
  const own = read.own
  if (!own) return 'not-read'
  if (!own.credentials) return 'signed-out'
  if (tabEmail && own.identity && canonicaliseEmail(tabEmail) !== canonicaliseEmail(own.identity)) return 'other-account'
  return 'signed-in'
}

/**
 * Whether the session's CLI is signed in, where the session runs. `here` is what this computer's own account state says of it
 * (the caller reads its store: Claude Code's account auth status, a registry account's last known state); it is the answer for a
 * session on this computer and no part of the answer for one on another machine, which is read from `machines` alone. The
 * machine's own words: Not read for a machine this computer does not know, one that was not read, one that did not answer, or
 * an account its read does not list. Before the machines, or this one, were read at all, it says nothing (pending).
 */
export function cliSignInOf(session: CliSignInSession, here: CliSignInKind, machines: CliSignInMachines): CliSignIn {
  if (session.sessionType !== 'ssh') return { kind: here, place: 'here' }
  const machine = sessionMachine(session, machines.machines)
  // A session on a setup token is signed in by it, whatever the machine's folder holds (what its read would say).
  if (session.tokenSignIn) return { kind: 'signed-in', place: 'machine', ...(machine ? { machine: machineLabel(machine) } : {}) }
  if (!machine) return { kind: machines.loaded === false ? 'pending' : 'not-read', place: 'machine' }
  const read = hostAccountsIn(machines.byProvider, session.provider, machine.did)
  if (!read) return { kind: 'pending', place: 'machine', machine: machineLabel(machine) }
  const kind = machineKind(read, sessionHostAccountId(session), session.accountEmail, !signsInByRegistry(session.provider), session.accountBinding)
  return { kind, place: 'machine', machine: machineLabel(machine) }
}

/** How a kind is drawn by the header's CLI part: its dot, its tint and its one word (none for a good state). The word of
 *  `not-checked` (the assistant is switched off here) is the caller's, from its own reason. The one mapping for both assistants. */
export function cliSignInPart(kind: CliSignInKind): { s: CapState; tone?: CapTone; word?: string } {
  switch (kind) {
    case 'signed-in': return { s: 'ok' }
    case 'signed-out': return { s: 'off', word: 'signed out' }
    case 'expired': return { s: 'warn', tone: 'warn', word: 'expired' }
    case 'error': return { s: 'down', tone: 'down', word: 'error' }
    case 'unknown': return { s: 'wait', word: 'unknown' }
    case 'pending': return { s: 'wait' }
    case 'not-checked': return { s: 'off' }
    case 'other-account': return { s: 'warn', tone: 'warn', word: 'other account' }
    case 'not-read': return { s: 'off', word: 'not read' }
  }
}

// -- What an account hovers with -----------------------------------------------------------------------------------------------

/** What of a session its account's address is read from. */
export type AddressedSession = Omit<Parameters<typeof sshMappedProfileId>[0], 'sessionType'> & { sessionType?: 'local' | 'ssh'; providerAccountId?: string }

/**
 * The e-mail address the app knows for the account a session runs on; '' when it knows none. What the session itself read (its
 * status line, or its start on a machine) comes first: it is what is signed in there now. Before that, the account it was
 * started on: a registry account's label where that is an address (a key's name is none), else its profile's address.
 */
export function sessionAccountAddress(
  session: AddressedSession,
  sources: { profiles: ReadonlyArray<{ id: string; accountEmail?: string; isPrimary?: boolean }>; snapshot: AccountsSnapshot | null },
): string {
  const read = session.accountEmail?.trim()
  if (!namedByEmail(session)) {
    // The account the session is counted under: on a machine the one its record names, never this computer's default.
    const label = sessionCountedAccount(session, sources.snapshot)?.providerLabel?.trim()
    return read || (label?.includes('@') ? label : '')
  }
  const reported = read || session.sshRemoteAccount?.trim()
  if (reported) return reported
  // On a machine the profile stands in only until the machine is heard from (sshMappedProfileId).
  const id = session.sessionType === 'ssh'
    ? sshMappedProfileId(session, sources.profiles)
    : (session.profileId ?? sources.profiles.find((p) => p.isPrimary)?.id)
  return sources.profiles.find((p) => p.id === id)?.accountEmail?.trim() ?? ''
}

/** The hover of an account a press opens the Switch account list at: its address, where one is known, then what the press does. */
export function switchHover(address: string): string {
  return address ? `${address}\nSwitch account` : 'Switch account'
}

// -- The name of an account known only by an email (2.1.3-beta.42, PARI42 PR 5, D38) ---------------------------------------------

/** An account named by its email alone, as the header and the strip name a remote one: its profile name or alias, else the email
 *  cut in the middle. */
export function nameByEmail(email: string, profiles: Parameters<typeof resolveAccountNameByEmail>[1], aliases: Record<string, string> | undefined): string {
  const r = resolveAccountNameByEmail(email, profiles, aliases)
  return r === email ? middleTruncateEmail(email) : r
}

/**
 * The name a session on a machine's OWN sign-in goes by (the strip's rule, now the header's too): a session on a machine whose
 * record names no account of this computer's registry (no chip) runs on the sign-in the machine holds, and is named by the email
 * its start read there. None for a session on this computer, for one that has a chip (that names it), and for one whose start read
 * no email. `nameOf` turns the email into the name, as the surface does (nameByEmail over its profiles and aliases).
 */
export function machineOwnAccountName(
  session: { sessionType?: 'local' | 'ssh'; accountEmail?: string },
  chip: ProviderAccountChip | null,
  nameOf: (email: string) => string,
): string | null {
  const email = session.sessionType === 'ssh' && !chip ? session.accountEmail?.trim() : undefined
  return email ? nameOf(email) : null
}
