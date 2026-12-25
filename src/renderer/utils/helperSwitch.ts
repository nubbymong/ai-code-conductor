// src/renderer/utils/helperSwitch.ts
//
// 2.1.3-beta.20 section 5: Switch Account on a tab through the session helper
// (frame 3). As a local tab's: pin the new account and Restart on it; the
// tab's launch on its machine then runs in that account's own folder there
// (phase 3, remote-helper/host-accounts.ts accountBinding), and its CLI
// continues the conversation (carryConversation: its SSH `reconnect`), which
// is there for every account because each account's folder links
// `~/.claude/projects` (shared/account-folder.ts).
//
// Two things a local switch does not need:
//  - An account not signed in on that machine (as its last read found it) is
//    not switched to: the not-signed-in notice opens instead (frame 2), with
//    Sign in on that machine, another account signed in there, and Cancel.
//  - A tab whose session the helper keeps until it is ended would only attach
//    again to that session, which runs on the old account; so its session is
//    ended first (End, as its close question's), then the tab starts on the
//    new account. When that End fails the tab stays on its account, starts
//    again there, and the app says why. While nothing is known of the account
//    there (the machine not read yet) nothing is ended: the app says to press
//    Check first (round 1, NIT-8).
import type { Session } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { isAccountActive } from '../../shared/account-types'
import { persistLastUsedAccount, persistSessionProviderAccount } from '../session-persistence'
import { hostEarlierInstall, hostElsewhere, hostLaunchable, machineLabel, sessionMachine } from './hostAccounts'
import { hostAccountsOf } from '../stores/hostAccountsStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { registryHostAccounts, sessionHostAccountId, signsInByRegistry } from './hostProviderAccounts'
import { lastSetupTokens, tokenSignsInThere } from './machineStart'

/** Tabs whose switch is ending their kept session: a second pick meanwhile is ignored. */
const switching = new Set<string>()

/** The two ids name different accounts (undefined: the machine's own sign-in). */
function differs(current: string | undefined, next: string | undefined): boolean {
  return (current ?? undefined) !== (next ?? undefined)
}

/** Where a switch of helper tab `session` to `nextId` goes, read with no
 *  side effect: nowhere (`none`: the same account, one that is not active,
 *  or a switch in progress), the not-signed-in notice, the "Check first"
 *  message (`not-read`), or the restart on it (`switch`). */
function helperSwitchRoute(session: Session, nextId: string | undefined): 'none' | 'notice' | 'not-read' | 'switch' {
  // 2.1.3-beta.25 plan phase 4: a provider whose accounts sign in on machines
  // as registry accounts (Codex) switches its `providerAccountId`, to one of
  // its own accounts that is active, by that provider's read of the machine.
  const registry = signsInByRegistry(session.provider) ? session.provider : undefined
  if (!nextId || !differs(sessionHostAccountId(session), nextId) || switching.has(session.id)) return 'none'
  if (registry) {
    const target = registryHostAccounts(useProviderAccountsStore.getState().snapshot, registry).find((a) => a.id === nextId)
    if (!target || !target.active) return 'none'
  } else {
    const target = useAccountProfilesStore.getState().profiles.find((p) => p.id === nextId)
    if (!target || !isAccountActive(target)) return 'none'
  }
  const host = useHostAccountsStore.getState()
  const machine = sessionMachine(session, host.machines)
  const acc = machine ? hostAccountsOf(host, session.provider, machine.did) : undefined
  const there = acc?.accounts.find((a) => a.profileId === nextId)
  // 2.1.3-beta.44: an account ticked there, whose setup token a start would take, is one the tab can switch to.
  const byToken = !!machine && tokenSignsInThere(lastSetupTokens(), nextId, machine.did, session.sshConfig, acc)
  if (machine && acc && !byToken && (there?.state === 'not-signed-in' || there?.state === 'someone-else')) return 'notice'
  // The saved mark counts on an SSH Persistent tab only (isHelperTab).
  const kept = session.remoteVia === 'helper' && session.sshConfig?.detachable !== false
  if (kept && !byToken && !hostLaunchable(there?.state)) return 'not-read'
  return 'switch'
}

/** L5.1: whether a Switch Account of helper tab `session` to
 *  `nextId` asks first whether to carry the conversation, with no side
 *  effect: when it goes straight to the restart on that account, and when it
 *  goes to the not-signed-in notice, whose ways on (a sign-in there, another
 *  account) then switch as answered (HostNotice.newConversation). The
 *  "Check first" message switches nothing, so it asks nothing; the switch
 *  made after the Check asks then. */
export function helperSwitchAsks(session: Session, nextId: string | undefined): boolean {
  const route = helperSwitchRoute(session, nextId)
  return route === 'switch' || route === 'notice'
}

/**
 * Switch helper tab `session` to account `nextId`. `restart` is the tab's
 * Restart (useRestartSession). `carry` (default on): the next start
 * continues the tab's conversation; off for a new tab whose first launch
 * started nothing (the notice's other account), which starts a new one.
 * `newConversation` (a Switch Account's "Start a new
 * conversation", with `carry` off): the tab started, so its next start would
 * reconnect to its conversation there; the restart lets go of that and asks
 * for a new conversation outright (`freshConversation`). When the account is
 * not signed in there, the notice keeps it for the switch it leads to.
 * Returns what it did: `notice` (the account is not signed in there: the
 * notice opened), `switching`, or `none` (nothing to do: the same account,
 * an account that is not active, or a switch in progress).
 */
export function switchHelperTabAccount(
  session: Session,
  nextId: string | undefined,
  restart: (overrides?: Partial<Session>, options?: { freshConversation?: boolean; keepConversation?: boolean }) => boolean,
  opts: { carry?: boolean; newConversation?: boolean } = {},
): 'notice' | 'switching' | 'none' {
  const route = helperSwitchRoute(session, nextId)
  if (route === 'none' || !nextId) return 'none'
  const registry = signsInByRegistry(session.provider) ? session.provider : undefined
  const host = useHostAccountsStore.getState()
  // Round 1 (MAJOR-1): a switch is the tab's own next step; a wait it had for
  // a sign-in is over.
  host.dropWaits(session.id)
  const machine = sessionMachine(session, host.machines)
  const acc = machine ? hostAccountsOf(host, session.provider, machine.did) : undefined
  const there = acc?.accounts.find((a) => a.profileId === nextId)
  if (route === 'notice' && machine && acc && (there?.state === 'not-signed-in' || there?.state === 'someone-else')) {
    host.openNotice({
      kind: 'switch',
      ...(registry ? { provider: registry } : {}),
      sessionId: session.id,
      did: machine.did,
      machineName: machineLabel(machine),
      profileId: nextId,
      state: there.state,
      ...(there.state === 'someone-else' && there.facts?.identity ? { identity: there.facts.identity } : {}),
      signedInThere: acc.accounts.filter((a) => hostLaunchable(a.state) && a.profileId !== nextId && a.profileId !== sessionHostAccountId(session)).map((a) => a.profileId),
      carry: opts.carry !== false && opts.newConversation !== true,
      // Its ways on switch as the question was answered.
      ...(opts.newConversation === true ? { newConversation: true } : {}),
      ...(hostElsewhere(acc, nextId) ? { elsewhere: true } : {}),
      // Round 2 (R2-1): it may be this computer's own: the notice offers Adopt.
      ...(hostEarlierInstall(acc, nextId) ? { adoptable: true } : {}),
    })
    return 'notice'
  }
  // The saved mark counts on an SSH Persistent tab only (isHelperTab).
  const kept = session.remoteVia === 'helper' && session.sshConfig?.detachable !== false
  // Round 1 (NIT-8): ending a kept session before anything is known of the
  // account there could leave the tab with nothing running; Check first.
  if (route === 'not-read') {
    const where = machine ? machineLabel(machine) : 'its machine'
    host.showMessage({
      title: 'Switch account',
      text: `Which accounts are signed in on ${where} has not been read yet, so nothing was switched and the session this tab keeps there runs on. Press Check on ${where}'s card on the Machines page, then switch again.`,
    })
    return 'none'
  }
  const sessionId = session.id
  switching.add(sessionId)
  void (async () => {
    try {
      if (kept) {
        let ended = false
        let why = ''
        try {
          const r = await window.electronAPI?.machines?.remote?.endTab?.(sessionId, session.remoteDid)
          ended = r?.ok === true
          why = r?.message ?? ''
        } catch {
          why = 'The app did not answer.'
        }
        if (!ended) {
          useHostAccountsStore.getState().showMessage({
            title: 'Switch account',
            text: `The switch did not happen: the session this tab keeps on ${machine ? machineLabel(machine) : 'its machine'} could not be ended first, so the tab stays on its account and starts again there.${why ? ` ${why}` : ''}`,
          })
          restart(undefined, { keepConversation: true })
          return
        }
      }
      // The new account, pinned and saved as the tab's kind of account names it.
      if (registry) await persistSessionProviderAccount(sessionId, nextId)
      else void persistLastUsedAccount(sessionId, nextId)
      const pin = registry ? { providerAccountId: nextId } : { profileId: nextId }
      // A new conversation is not a reconnect either (as the
      // SSH "Start new" does): the latch a run that reached its CLI set is
      // let go, and the restart asks for a new conversation outright.
      if (opts.newConversation === true) restart({ ...pin, sshReachedClaudeRunning: false }, { freshConversation: true })
      else restart(opts.carry === false ? pin : { ...pin, carryConversation: true })
    } finally {
      switching.delete(sessionId)
    }
  })()
  return 'switching'
}
