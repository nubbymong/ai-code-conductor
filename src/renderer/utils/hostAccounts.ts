// src/renderer/utils/hostAccounts.ts
//
// 2.1.3-beta.20 section 5 (Accounts across machines; the owner-approved
// mockup .ccc-canvas/accounts-machines-beta20-v1.html, frames 1 to 4): what
// the Machines card, the Switch Account list and the not-signed-in notice say
// of one account's sign-in on one Linux machine, from that machine's last
// read (shared/host-accounts.ts, phase 3). Pure, so each line is pinned by a
// unit test. (Frame 1's account cards and their "to sign in on a machine"
// count went with the Account usage page, nubbymong/aicc_planning#499: the
// Accounts page names no machine, and the Machines page signs in, signs out
// and adopts per machine.)
//
// Every machine signs in on itself (Q7, parked to nubbymong/aicc_planning#443):
// Lend from this computer is not built yet. From 2.1.3-beta.25 (plan phase 4,
// aicc_planning#482) Codex accounts sign in on machines too: a sentence that
// names the assistant, its sign-in or where to end one takes that provider's
// words (HostSignInWords, from its renderer descriptor), Claude Code's when
// none are given.
import type { HostAccountSignIn, HostAdoptResult, HostMachineAccounts, HostSignInState, HostSignInWords } from '../../shared/host-accounts'
import { HOST_LAUNCHABLE_STATES, NAMELESS_ACCOUNT, NOT_HELD_ACCOUNT, folderOfStart, hostAccountNamer, joinNames, notHeldName, sentenceStart } from '../../shared/host-accounts'
import type { AccountProfile } from '../../shared/account-types'
import type { SshConfig } from '../../shared/types'
import { isContainerRuntime, parseDockerPostCommand } from '../../shared/container-command'
import type { TerminalConfig } from '../stores/configStore'
import { remoteAiccFolder, type RemoteSignInKind } from '../../shared/remote-machines'
import { sshTargetText } from '../../shared/remote-os'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'

/** The dot beside a line: signed in (`ok`), signed in as someone else
 *  (`warn`), or not signed in or not read (`none`: a hollow dot). */
export type HostLineTone = 'ok' | 'warn' | 'none'

/** One account on one machine, as a Machines row says it. */
export interface HostSignInLine {
  tone: HostLineTone
  text: string
  /** A second, smaller line. */
  sub?: string
  /** Hover text for the line. */
  title?: string
  /** The line's button: Sign in on that machine, Sign out there, or (round
   *  2, R2-1) Adopt a folder that may be this computer's own. */
  action?: 'sign-in' | 'sign-out' | 'adopt'
  /** The text is drawn muted (not signed in, not read). */
  muted: boolean
}

/** A machine as these lines name it: its card's name (its label). */
export interface HostMachineRef {
  did: string
  /** How its notices and lines name it (RemoteMachineView.name). */
  name: string
  /** `user@host:port` (RemoteMachineView.target). */
  target: string
  /** The machine's own name (RemoteMachineView.label; 2.1.3-beta.32, plan
   *  D39, planning #551): the name the user gave it, else the host's own
   *  name its last passing Check read, else `user@host`. A record from
   *  2.1.3-beta.31 or the last stable, named after the saved config it was
   *  added from, takes the host's name at its first Check of this build. */
  label: string
}

/** A machine's short name, as the cards, rows and lists say it: its own
 *  name, else its `user@host:port`. Sentences that must tell two machines
 *  apart (Remove's question) use its full `name`. */
export function machineLabel(m: Pick<HostMachineRef, 'label' | 'target'>): string {
  return m.label.trim() || m.target
}

/** The account's state there may start a helper tab (signed in in its own
 *  folder, or the machine's own sign-in is this account). */
export function hostLaunchable(state: HostSignInState | undefined): boolean {
  return !!state && HOST_LAUNCHABLE_STATES.includes(state)
}

/** Where to end a sign-in the app could not sign out (main's END_IT_THERE). */
export const END_SIGN_IN_THERE = 'in your Claude account settings on claude.ai'

/** Fix round 1: Claude Code's words for its sign-in on a machine, the words
 *  of a provider whose descriptor gives none (hostSignInWords). */
export const DEFAULT_HOST_SIGN_IN_WORDS: HostSignInWords = Object.freeze({
  cli: 'Claude Code',
  signIn: 'Claude Code\'s own sign-in',
  remoteControl: true as const,
  home: '~/.claude',
  endItThere: END_SIGN_IN_THERE,
})

/** The Sign in button's hover text (frame 1), in the provider's words (`w`). */
export function signInOnTitle(machine: string, w: HostSignInWords = DEFAULT_HOST_SIGN_IN_WORDS): string {
  return `Opens a session on ${machine} and runs ${w.signIn} there${w.approve ? `: ${w.approve}` : ''}. The sign-in is kept on ${machine}.`
}

/** The notice's line under Sign in on <machine> (frame 2), in the provider's
 *  words: what runs there, the user's step, and Remote Control where a
 *  sign-in there gives it. `after`: what the tab does once it is signed in. */
export function signInHintText(machine: string, after: string, w: HostSignInWords = DEFAULT_HOST_SIGN_IN_WORDS): string {
  return `Runs ${w.signIn} in a session on ${machine}${w.approve ? `: ${w.approve}` : ''}. It stays signed in there${w.remoteControl ? `, so Remote Control works on ${machine}` : ''}. ${after}`
}

/**
 * The account's folder on that machine was made by the app on another
 * computer (phase 3's `elsewhere`, round 1: two of the user's computers on one
 * host login, or a shared one). This computer never reads, signs in, signs
 * out or removes it, so no surface offers Sign in there for it.
 */
export function hostElsewhere(acc: Pick<HostMachineAccounts, 'elsewhere'> | undefined, profileId: string): boolean {
  return !!acc?.elsewhere?.includes(profileId)
}

/**
 * Round 2 (R2-1): the account's folder there carries another install's mark,
 * and every such folder on that machine is named by one of this computer's
 * accounts (phase 3 round 2's `mayBeEarlierInstall`), so it may be this
 * computer's own from an earlier install of the app. The lines say so and
 * offer Adopt (the user's own choice; main's MACHINES_REMOTE_ACCOUNTS_ADOPT).
 */
export function hostEarlierInstall(acc: Pick<HostMachineAccounts, 'elsewhere' | 'mayBeEarlierInstall'> | undefined, profileId: string): boolean {
  return acc?.mayBeEarlierInstall === true && hostElsewhere(acc, profileId)
}

/** What the lines know of the account there besides its read state. */
export interface HostLineOptions {
  /** Its folder there is the app on another computer's (hostElsewhere). */
  elsewhere?: boolean
  /** Round 2 (R2-1): and it may be this computer's own (hostEarlierInstall). */
  earlierInstall?: boolean
  /** Why the machine's last read did not answer. */
  why?: string
}

/** The words for an account whose folder there another computer uses. */
export const ELSEWHERE_TEXT = 'Used by the app on another computer'
/** Round 2 (R2-1): the words for one that may be this computer's own. */
export const EARLIER_INSTALL_TEXT = 'May be this computer\'s own from an earlier install'

/** Its folder there blocks a sign-in from here: not signed in there (the
 *  machine's own sign-in as the account still starts it). */
const blockedElsewhere = (a: Pick<HostAccountSignIn, 'state'> | undefined, opts: HostLineOptions): boolean =>
  opts.elsewhere === true && a?.state === 'not-signed-in'

/**
 * A row of a machine's Accounts (frame 4; 2.1.3-beta.23, aicc_planning#464:
 * the approved mockup's one-line rows): Sign out where the account is signed
 * in there (the machine's own sign-in too: that one asks first, Q5), Sign in
 * where it is not, and nothing while the machine was not read ("Unknown") or
 * while its folder there is the app on another computer's. The row is on the
 * machine's own card, so its words leave the machine's name out ("Signed
 * in"); `sub` is the longer sentence, the row's hover text. `who` is the
 * account's name on this computer.
 */
export function machineAccountLine(a: Pick<HostAccountSignIn, 'state' | 'facts'> | undefined, machine: string, who: string, opts: HostLineOptions = {}): HostSignInLine {
  if (blockedElsewhere(a, opts) && opts.earlierInstall) {
    return {
      tone: 'warn', text: EARLIER_INSTALL_TEXT,
      sub: `Its folder on ${machine} carries another install's mark. If it is this computer's own, Adopt makes it so again; if it is the app's on another computer, leave it.`,
      action: 'adopt', muted: false,
    }
  }
  if (blockedElsewhere(a, opts)) return { tone: 'none', text: ELSEWHERE_TEXT, sub: `Its folder on ${machine} was made by the app on another computer, which signs it in and out there.`, muted: true }
  const why = opts.why
  switch (a?.state) {
    case 'signed-in-here':
      return { tone: 'ok', text: 'Signed in', action: 'sign-out', muted: false }
    case 'machine-own':
      return { tone: 'ok', text: 'Signed in', sub: `${machine} was already signed in as ${who}, so that sign-in is used.`, action: 'sign-out', muted: false }
    case 'not-signed-in':
      return { tone: 'none', text: 'Not signed in', action: 'sign-in', muted: true }
    case 'someone-else': {
      const as = a.facts?.identity ? `as ${a.facts.identity}` : 'as an account it does not name'
      return { tone: 'warn', text: 'Signed in as another account', sub: `Its sign-in there is ${as}, so it is not used. Sign it out, then sign in again as ${who}.`, action: 'sign-out', muted: false }
    }
    default:
      return { tone: 'none', text: 'Unknown', sub: why ? `Its last read did not answer: ${why}` : 'Not read yet. Press Check to read it.', muted: true }
  }
}

/** How the Switch Account list marks an account for a helper tab (frame 3). */
export interface HostSwitchMark {
  /** After the account's name: " · <text>". */
  text: string
  /** Drawn in the warning colour: picking it asks how to sign in there. */
  warn: boolean
  /** Hover text, when it says more. */
  title?: string
  /** Picking it opens the not-signed-in notice instead of switching. */
  needsSignIn: boolean
}

/**
 * The Switch Account list's mark for one account on the tab's machine:
 * signed in there, not signed in there, or signed in there as another
 * account. None while the machine was not read (the switch's launch reads it,
 * and says why when it starts nothing).
 */
export function switchMachineMark(a: Pick<HostAccountSignIn, 'state'> | undefined, machine: string, opts: HostLineOptions = {}): HostSwitchMark | undefined {
  if (hostLaunchable(a?.state)) return { text: `signed in on ${machine}`, warn: false, needsSignIn: false }
  if (blockedElsewhere(a, opts) && opts.earlierInstall) return { text: `may be this computer's own on ${machine}`, warn: true, needsSignIn: true, title: `Its folder on ${machine} carries another install's mark, and may be this computer's own from an earlier install. Choosing it asks how this session goes on.` }
  if (blockedElsewhere(a, opts)) return { text: `used by the app on another computer on ${machine}`, warn: true, needsSignIn: true, title: `Its folder on ${machine} is used by the app on another computer. Choosing it asks how this session goes on.` }
  if (a?.state === 'not-signed-in') return { text: `not signed in on ${machine}`, warn: true, needsSignIn: true, title: `Not signed in on ${machine}. Choosing it asks how to sign in there.` }
  if (a?.state === 'someone-else') return { text: `signed in as another account on ${machine}`, warn: true, needsSignIn: true, title: `Signed in on ${machine} as another account. Choosing it asks how to sign in there.` }
  return undefined
}

/** The machine a tab runs on: its kept session's machine (`remoteDid`),
 *  else the added machine its SSH target is. */
export function sessionMachine<M extends HostMachineRef>(
  session: { remoteDid?: string; sshConfig?: Pick<SshConfig, 'host' | 'port' | 'username'> } | null | undefined,
  machines: readonly M[],
): M | undefined {
  if (!session?.sshConfig) return undefined
  if (session.remoteDid) {
    const kept = machines.find((m) => m.did === session.remoteDid)
    if (kept) return kept
  }
  const target = sshTarget(session.sshConfig)
  return machines.find((m) => m.target === target)
}

/** A saved SSH config's target as a machine's card names it: `user@host:port`
 *  (the one form, shared/remote-os.ts sshTargetText). */
export function sshTarget(ssh: Pick<SshConfig, 'host' | 'port' | 'username'>): string {
  return sshTargetText(ssh)
}

/**
 * The saved SSH config a sign-in tab on `machine` starts from (phase 3's open
 * item): one whose target is the machine's and that the session helper takes
 * (no container), the one the machine was added from first. Null when none
 * is. 2.1.3-beta.31 (plan step L10.5, planning #543): a config marked Windows
 * is taken too, as one made in the New Session dialog for a Windows machine
 * always was (it names no Remote OS): the helper takes a Windows machine's
 * tabs since 2.1.3-beta.30, and the machine, not the config, says what it
 * is. 2.1.3-beta.26 (planning #486): a config with a
 * post-connect command is taken too (its tabs go through the helper now, and
 * may need an account signed in there); the sign-in tab takes only its
 * target, never its command. A legacy docker command is a container.
 * 2.1.3-beta.26 (planning #487): a config that keeps a password is taken
 * too (its machine signs in with that password through the app's askpass),
 * after every key one, so a machine added from a password config still has
 * its sign-in.
 *
 * 2.1.3-beta.32 (plan D41, planning #551): a machine is added by its address,
 * not from a saved config, so one may have no saved config at all. With none
 * that serves, the tab starts from a config made from the machine's own
 * record (recordSignInConfig): its user, address and port, signing in as the
 * record does. Step L5.5: a machine that signs in with its saved password
 * has one made too; main's askpass gives its ssh the password kept under the
 * machine's id, which no config names. Null for a target that is not
 * `user@host:port`.
 */
export function signInConfigFor(
  machine: Pick<HostMachineRef, 'target' | 'label'> & { did?: string; signIn?: RemoteSignInKind },
  configs: readonly TerminalConfig[],
): TerminalConfig | null {
  const usable = configs.filter((c) => {
    const s = c.sessionType === 'ssh' ? c.sshConfig : undefined
    if (!s || sshTarget(s) !== machine.target) return false
    return !isContainerRuntime(parseDockerPostCommand(s.postCommand ?? '') ?? undefined) && !s.dockerContainer?.trim() && s.runtime?.type !== 'container'
  })
  const byKey = usable.filter((c) => c.sshConfig?.hasPassword !== true)
  const byPassword = usable.filter((c) => c.sshConfig?.hasPassword === true)
  for (const group of [byKey, byPassword]) {
    const found = group.find((c) => c.label === machine.label) ?? group[0]
    if (found) return found
  }
  return recordSignInConfig(machine)
}

/** `user@host:port` taken apart, or null when it is not one. A user or
 *  host that ssh could read as an option (a leading `-`) or that holds a
 *  space or a control character is not one: a sign-in config is never made
 *  from it, whatever the record says. */
export function targetParts(target: string): { user: string; host: string; port: number } | null {
  const at = target.indexOf('@')
  const colon = target.lastIndexOf(':')
  if (at <= 0 || colon <= at + 1 || colon === target.length - 1) return null
  if (/^-|@-|[\s\x00-\x1f\x7f]/.test(target)) return null
  const port = Number(target.slice(colon + 1))
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { user: target.slice(0, at), host: target.slice(at + 1, colon), port }
}

/** The id of a config made from a machine's record: never a saved config's. */
export const RECORD_CONFIG_PREFIX = 'machine:'

/** A sign-in tab's config made from a machine's record (2.1.3-beta.32, D41):
 *  its user, address and port, the home folder. Never saved. Null for a
 *  target that is not `user@host:port`. Step L5.5 (planning #551): a machine
 *  that signs in with a password has one too, the same: the tab carries no
 *  password and names no saved config, and main's askpass gives its ssh the
 *  password kept under the machine's id (else a saved config's for that
 *  user, address and port), as it gives every ssh to that machine; a key
 *  file in the record goes to that ssh the same way, in main. */
export function recordSignInConfig(machine: Pick<HostMachineRef, 'target' | 'label'> & { did?: string; signIn?: RemoteSignInKind }): TerminalConfig | null {
  const t = targetParts(machine.target)
  if (!t) return null
  return {
    id: `${RECORD_CONFIG_PREFIX}${machine.did ?? machine.target}`,
    label: machineLabel(machine),
    workingDirectory: '',
    color: '',
    sessionType: 'ssh',
    provider: DEFAULT_PROVIDER_ID,
    sshConfig: { host: t.host, port: t.port, username: t.user, remotePath: '~' },
  }
}

/** What Remove signs out on a machine (frame 4), from its last read: the
 *  accounts whose own folder there holds a sign-in, the account signed in by
 *  the machine's own sign-in (which Remove leaves as it is), and whether the
 *  machine was read at all since the app started. */
export interface RemoveListing {
  /** The accounts signed in there in a folder of their own: each keyed by
   *  its account (two accounts may share a name), with its name. Final
   *  review round 3 (F3-1): one item names the folders of accounts this
   *  computer no longer holds, counted (`count`, how many accounts it is;
   *  absent: one). */
  signedIn: Array<{ key: string; name: string; count?: number }>
  /** The account the machine's own sign-in is, or null. Fix round 1: two
   *  providers' listings joined name each one's (`ownCount` of them). */
  own: string | null
  /** How many accounts `own` names (absent: one). */
  ownCount?: number
  /** The machine was read since the app started. */
  read: boolean
  /** Account folders there the app on another computer made: Remove leaves them. */
  elsewhere: number
  /** Round 2 (R2-1): the names of the accounts whose folders there may be
   *  this computer's own from an earlier install (they stay; Adopt first). */
  earlier: string[]
  /** Round 2 (R2-1): folders an earlier build made there for accounts this
   *  computer does not hold (they stay). Final review round 4 (F4-2): kept
   *  only to count them (oldMarkerStayText(n)), as main counts them; no
   *  surface names them by profile id. */
  oldMarker: string[]
}

/** Final review, round 1 (F-3): a name that starts a sentence (the words for
 *  accounts this computer no longer holds too). Round 2 (F2-1): in
 *  shared/host-accounts.ts, which main's answers use as well; these lines and
 *  their tests take it from here. Round 3 (F3-1): so are the words for an
 *  account this computer does not hold (NOT_HELD_ACCOUNT, notHeldName), a
 *  folder's possessive (folderOfStart) and how lists join (joinNames). */
export { sentenceStart, NOT_HELD_ACCOUNT, notHeldName, folderOfStart, joinNames }

/** Final review round 3 (F3-1): how many accounts Remove's listing names
 *  (its counted item for accounts no longer on this computer counts each). */
export function listingCount(listing: Pick<RemoveListing, 'signedIn'>): number {
  return listing.signedIn.reduce((n, x) => n + (x.count ?? 1), 0)
}

/** Remove's sentence for the account the machine's own sign-in is, which
 *  Remove leaves as it is. */
export function ownStaysText(own: string, machine: string, count = 1): string {
  if (count > 1) return `${sentenceStart(own)} are signed in there by ${machine}'s own sign-ins, which Remove leaves as they are.`
  return `${sentenceStart(own)} is signed in there by ${machine}'s own sign-in, which Remove leaves as it is.`
}

/** Remove's sentence for the folders another computer's app uses there, which stay. */
export function elsewhereStayText(n: number): string {
  return n === 1
    ? 'One account folder there is used by the app on another computer and stays.'
    : `${n} account folders there are used by the app on another computer and stay.`
}

/** Round 2 (R2-1): Remove's sentence for folders that may be this computer's
 *  own from an earlier install, in main's words (its Remove answer), with the
 *  step that works before Remove: Adopt on this card. */
export function earlierInstallStayText(names: readonly string[]): string {
  const one = names.length === 1
  return `${sentenceStart(joinNames(names))}: ${one ? 'its folder' : 'their folders'} there ${one ? 'carries' : 'carry'} another install's mark, and may be this computer's own from an earlier install of the app; Remove leaves ${one ? 'it as it is' : 'them as they are'}. To sign ${one ? 'it' : 'them'} out from here, choose Adopt on this card first.`
}

/** Round 2 (R2-1): Remove's sentence for the `n` folders an earlier build
 *  made there for accounts this computer does not hold, named as main names
 *  them. Final review round 3 (F3-1): counted as every surface names such
 *  accounts (notHeldName), never by their profile ids. */
export function oldMarkerStayText(n: number): string {
  const one = n === 1
  return `${one ? 'The folder' : 'The folders'} an earlier build of the app made there for ${notHeldName(n)} ${one ? 'stays' : 'stay'} signed in there as ${one ? 'it is' : 'they are'}.`
}

/** Round 2 (R2-1): the confirm before Adopt, naming the accounts and what
 *  Adopt does and does not do (only their folders' marks change). */
export function adoptConfirmText(machine: string, names: readonly string[]): string {
  const one = names.length === 1
  return `Adopt ${joinNames(names)} on ${machine}? ${one ? 'Its folder' : 'Their folders'} there ${one ? 'carries' : 'carry'} another install's mark. If ${one ? 'it is' : 'they are'} this computer's own from an earlier install of the app, Adopt makes ${one ? 'it' : 'them'} this computer's again; nothing is signed in, out or removed. If ${one ? 'it is' : 'they are'} the app's on another computer, do not adopt ${one ? 'it' : 'them'}.`
}

/** Round 3 (R3-3): the Adopt button's hover text: every folder it adopts on
 *  that machine. Round 4 (R4-6): and what Adopt does with them. */
export function adoptButtonTitle(machine: string, names: readonly string[]): string {
  const one = names.length === 1
  return `Asks first, then makes ${one ? 'the folder' : 'the folders'} for ${joinNames(names)} on ${machine} this computer's again. ${one ? 'It carries' : 'They carry'} another install's mark and may be this computer's own from an earlier install.`
}

/** Round 2 (R2-1): the folders on machine `acc` that Adopt may take: those
 *  its last read named as another install's, for accounts this computer
 *  holds (`held`), in the machine's order. */
export function adoptableIds(acc: Pick<HostMachineAccounts, 'elsewhere'> | undefined, held: ReadonlySet<string>): string[] {
  return (acc?.elsewhere ?? []).filter((id) => held.has(id))
}

/** This computer's account profiles, as these names need them. */
export type HostNamedProfile = Pick<AccountProfile, 'id' | 'accountEmail' | 'name'>

/** Round 6 (R6-1): an account with no name, alias or email, where its name
 *  falls in the middle of a sentence. Final review (F-3): a Machines card's
 *  sentences name it so too, with a capital where it starts one
 *  (sentenceStart); its row reads 'Account'. Round 2 (F2-1): in
 *  shared/host-accounts.ts, so main's answers that the card shows as its
 *  notice (Sign out, Remove) name it so as well. Round 3 (F3-1): and the
 *  notice and the sign-in tab's name, which said 'That account'. */
export { NAMELESS_ACCOUNT }

/** Round 4 (R4-5): an account of this computer by name, as Adopt's confirm
 *  and the notice name it: its profile's name, else its alias, else its
 *  email; NAMELESS_ACCOUNT (or a row's own word) when it has none of them,
 *  and NOT_HELD_ACCOUNT when it is not one of `profiles`. Round 5 (R5-2):
 *  the one copy of this rule; the sign-in tab's name (hostSignIn.ts
 *  hostAccountName) calls it over the stores. Final review round 3 (F3-1):
 *  in shared/host-accounts.ts, and main names accounts by it too. */
export { hostAccountNamer }

/** Round 4 (R4-5, R4-7), round 5 (R5-3): the Adopt button's hover text, on
 *  an account card and on a row of a machine's Accounts alike: every folder
 *  Adopt takes on that machine (`acc`, its last read), named as the confirm
 *  it opens names them. */
export function adoptTitleOn(machine: string, acc: Pick<HostMachineAccounts, 'elsewhere'> | undefined, profiles: readonly HostNamedProfile[], aliases: Record<string, string> | undefined): string {
  return adoptButtonTitle(machine, adoptableIds(acc, new Set(profiles.map((p) => p.id))).map(hostAccountNamer(profiles, aliases, NAMELESS_ACCOUNT)))
}

/** Asked from a tab's notice: the tab, the account it asked for, and why it
 *  asked (its start was refused, or its Switch Account did not happen). */
export interface AdoptTab {
  label: string
  profileId: string
  kind: 'launch' | 'switch'
}

/**
 * Round 3 (R3-2), round 4 (R4-1, R4-3, R4-4): what to do once Adopt adopted
 * `adopted` (profile ids; none: nothing). A tab starts on an adopted folder
 * at its next start. Asked from a tab's notice and its own account adopted:
 * Restart it (its start was refused), or switch it again (its switch did not
 * happen, and a Restart starts it on its old account). Otherwise a tab on an
 * account adopted, named: main's answer may also name one not adopted.
 */
export function adoptNextText(adopted: readonly string[], nameOf: (profileId: string) => string, tab?: AdoptTab): string {
  if (adopted.length === 0) return ''
  if (tab && adopted.includes(tab.profileId)) {
    return tab.kind === 'launch' ? `Restart ${tab.label} to start it there.` : `Switch ${tab.label} to ${nameOf(tab.profileId)} again to move it there.`
  }
  const names = adopted.map(nameOf)
  if (names.length === 1) return `Restart a tab on ${names[0]} to start it there.`
  return `Restart a tab on one of those accounts, ${joinNames(names, 'or')}, to start it there.`
}

/**
 * Final review (F-4): what Adopt did, as its dialog says it. The accounts
 * adopted and those not adopted (with main's reason) are named by `nameOf`,
 * this computer's naming rule, as Adopt's confirm and next step name them,
 * with the aliases the renderer holds now (main reads them from the saved
 * settings). When Adopt ran on nothing, main's own sentence (a refusal).
 */
export function adoptResultText(r: Pick<HostAdoptResult, 'ok' | 'message' | 'adopted' | 'notAdopted'>, nameOf: (profileId: string) => string): string {
  const not = r.notAdopted ?? []
  if (r.adopted.length === 0 && not.length === 0) return r.message || (r.ok ? 'Adopted.' : 'Nothing was adopted.')
  const one = r.adopted.length === 1
  const done = r.adopted.length > 0 ? `Adopted ${joinNames(r.adopted.map(nameOf))}: ${one ? 'its folder' : 'their folders'} there ${one ? 'is' : 'are'} this computer's now.` : ''
  const failed = not.length > 0 ? `Not adopted: ${not.map((x) => `${nameOf(x.profileId)}: ${x.why}`).join('; ')}.` : ''
  return [done, failed].filter(Boolean).join(' ')
}

/** Remove's listing for machine `acc` (undefined: never read). `nameOf`
 *  names an account of this computer. */
export function removeListing(acc: HostMachineAccounts | undefined, nameOf: (profileId: string) => string): RemoveListing {
  if (!acc || acc.readAt === null) return { signedIn: [], own: null, read: false, elsewhere: 0, earlier: [], oldMarker: [] }
  // A read that did not answer keeps each account's folder as the last one
  // that did found it (machineAccounts), so a folder there is listed.
  const signedIn: RemoveListing['signedIn'] = acc.accounts
    .filter((a) => a.folder && (acc.ok ? a.state === 'signed-in-here' || a.state === 'someone-else' : true))
    .map((a) => ({ key: a.profileId, name: nameOf(a.profileId) }))
  if (acc.others.length > 0) signedIn.push({ key: 'others', name: notHeldName(acc.others.length), count: acc.others.length })
  const own = acc.ok ? acc.accounts.find((a) => a.state === 'machine-own') : undefined
  const elsewhere = acc.elsewhere ?? []
  const earlier = acc.mayBeEarlierInstall === true ? elsewhere.map(nameOf) : []
  return {
    signedIn, own: own ? nameOf(own.profileId) : null, read: true,
    elsewhere: earlier.length > 0 ? 0 : elsewhere.length,
    earlier,
    oldMarker: [...(acc.oldMarker ?? [])],
  }
}

/** 2.1.3-beta.25 plan phase 4: two providers' Remove listings as one, since
 *  Remove signs out every provider's folders there: `b` (another provider's,
 *  Codex's) joins `a` only once it was read; the folders of accounts this
 *  computer no longer holds are one counted item. Fix round 1: it names each
 *  provider's machine-own account. Fix round 2: its `read` is `a`'s (a `b`
 *  never read is not joined); whether each provider was read is said by
 *  Remove's not-answering question from each part's own listing
 *  (RemovePart, removeNotAnsweringText), never from this one. */
export function joinListings(a: RemoveListing, b: RemoveListing): RemoveListing {
  if (!b.read) return a
  const othersOf = (l: RemoveListing): number => l.signedIn.find((x) => x.key === 'others')?.count ?? 0
  const others = othersOf(a) + othersOf(b)
  const named = [...a.signedIn, ...b.signedIn].filter((x) => x.key !== 'others')
  const owns = [a, b].filter((l) => l.own !== null)
  const ownCount = owns.reduce((n, l) => n + (l.ownCount ?? 1), 0)
  return {
    signedIn: others > 0 ? [...named, { key: 'others', name: notHeldName(others), count: others }] : named,
    own: owns.length > 0 ? joinNames(owns.map((l) => l.own as string)) : null,
    ...(ownCount > 1 ? { ownCount } : {}),
    read: a.read,
    elsewhere: a.elsewhere + b.elsewhere,
    earlier: [...a.earlier, ...b.earlier],
    oldMarker: [...a.oldMarker, ...b.oldMarker],
  }
}

/** Fix round 1: one provider's part of Remove's not-answering question: its
 *  own listing (removeListing) and its words (hostSignInWords). */
export interface RemovePart {
  listing: RemoveListing
  words: HostSignInWords
  /** Its accounts are named by their assistant ("which Codex accounts"), as
   *  main names any provider's but the default's (accountsLeftText). */
  named?: boolean
  /** This computer holds none of its accounts: never read, it says nothing,
   *  as main's does not. */
  holdsNone?: boolean
}

/** What one part says is left signed in there and where to end it; '' for nothing. */
function leftSignedInText(machine: string, part: RemovePart): string {
  const { listing, words } = part
  if (!listing.read) {
    if (part.holdsNone) return ''
    return `The app has not read which ${part.named ? `${words.cli} ` : ''}accounts are signed in on ${machine} since it started; any signed in there stay signed in until you sign them out there, or end those sign-ins ${words.endItThere}.`
  }
  // Final review round 3 (F3-1): "stays" or "stay" by the accounts named, as
  // main's accountsLeftText says it.
  const n = listingCount(listing)
  if (n === 0) return ''
  const one = n === 1
  return `${sentenceStart(joinNames(listing.signedIn.map((x) => x.name)))} ${one ? 'stays' : 'stay'} signed in on ${machine} until you sign ${one ? 'it' : 'them'} out there, or end ${one ? 'that sign-in' : 'those sign-ins'} ${words.endItThere}.`
}

/**
 * Remove's question when the machine did not answer (frame 4's second
 * variant): nothing can be signed out there now, each account left signed in
 * there and where to end it, and that the app forgets the machine while its
 * folder in ~/.aicc stays. "Remove anyway" forgets it. Fix round 1: `listing`
 * is one listing, said in Claude Code's words, or each provider's part, each
 * said in its own words, in their order. 2.1.3-beta.30: `folder`, where that
 * folder is on the machine (shared remoteAiccFolder: AppData\Local\aicc on
 * a Windows one).
 */
export function removeNotAnsweringText(machine: string, listing: RemoveListing | readonly RemovePart[], folder = remoteAiccFolder(false)): string {
  const parts: readonly RemovePart[] = 'signedIn' in listing ? [{ listing, words: DEFAULT_HOST_SIGN_IN_WORDS }] : listing
  const head = `${machine} did not answer, so nothing can be signed out there now.`
  const tail = `The app forgets ${machine}; its folder in ${folder} stays.`
  return [head, ...parts.map((p) => leftSignedInText(machine, p)).filter(Boolean), tail].join(' ')
}

/**
 * The confirm before signing out a machine's own sign-in (Q5): it names it as
 * the machine's own sign-in (its ~/.claude, not a folder the app made), and
 * that signing it out signs Claude Code out there for everything that uses it.
 * Fix round 1: in the provider's words (a Codex one's is its ~/.codex).
 */
export function machineOwnSignOutText(machine: string, who: string, w: HostSignInWords = DEFAULT_HOST_SIGN_IN_WORDS): string {
  return `${sentenceStart(who)} is signed in on ${machine} by that machine's own sign-in (its ${w.home}), not one the app made. Signing it out signs ${w.cli} out on ${machine} for everything that uses that sign-in.`
}
