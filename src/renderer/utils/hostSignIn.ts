// src/renderer/utils/hostSignIn.ts
//
// 2.1.3-beta.20 section 5: "Sign in on <machine>" (an account card, the
// not-signed-in notice, and Sign in on a row of a machine's Accounts on the
// Machines page, 2.1.3-beta.23). It opens a
// sign-in tab: a pty spawn with the machine's saved SSH config, the account
// (`profileId`) and HOST_SIGN_IN_SPAWN_FIELD, which main runs through the
// session helper as the CLI's own sign-in in that account's folder there
// (phase 3, remote-helper/index.ts signInPty). Its end reads the machine
// again, and the cards and the Machines page follow from that read.
//
// The tab is transient (never saved, so never resumed) and shell-only (never
// switched, never asked for an account at its start), and its SSH config is
// a plain SSH one (its close asks nothing; main runs it so anyway).
import { generateId } from './id'
import { useSessionStore } from '../stores/sessionStore'
import { useConfigStore } from '../stores/configStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useSettingsStore } from '../stores/settingsStore'
import { goToSession } from '../lib/goToSession'
import { hostAccountNamer, hostLaunchable, machineLabel, signInConfigFor, type HostMachineRef } from './hostAccounts'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { registryHostAccounts, registryHostNamer, signsInByRegistry } from './hostProviderAccounts'
import type { ProviderId } from '../../shared/types'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { NOT_HELD_ACCOUNT, type HostSignInState } from '../../shared/host-accounts'
import { PROFILE_ID_RE, isWebSessionAccountId } from '../../shared/account-web-session'
import { ACCOUNT_STATE_WORDS, type AccountMachineState } from '../../shared/account-state-words'
import { closeSessionBatch } from './closeSessionBatch'
import { reportSpawnEnd } from './spawnEndNotice'
import { hasSpawned } from '../ptyTracker'
import { signInTabStartsClaude } from './signInBanner'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_MS, TOAST_WORDS } from '../lib/tab-toast-words'
import { parentOfPartnerPtyId } from '../../shared/multi-spawn-rule'
import type { TerminalLinkWhy } from '../../shared/terminal-link'
import { NORMAL_WINDOW_WORD } from '../components/accounts/words'

/** The account's name as the app's lists name it (its profile's name, else
 *  its alias, else its email), over the stores. Phase 5 round 5 (R5-2): by
 *  the one naming rule, hostAccountNamer. Final review round 3 (F3-1): with
 *  its words for an account with no name, or one this computer does not
 *  hold, in lower case, as they end the tab's name. */
export function hostAccountName(profileId: string, provider?: ProviderId): string {
  // 2.1.3-beta.25 phase 4: a registry account (Codex) by the registry's name for it.
  if (signsInByRegistry(provider)) return registryHostNamer(registryHostAccounts(useProviderAccountsStore.getState().snapshot, provider ?? DEFAULT_PROVIDER_ID), NOT_HELD_ACCOUNT)(profileId)
  return hostAccountNamer(useAccountProfilesStore.getState().profiles, useSettingsStore.getState().settings.accountAliases)(profileId)
}

/** The sign-in tab's name. */
export function hostSignInTabLabel(machine: string, who: string): string {
  return `Sign in on ${machine}: ${who}`
}

/**
 * Open a sign-in tab for `profileId` on `machine` and bring it forward.
 * Refused, saying why, when no saved SSH config that the session helper
 * takes reaches that machine. 2.1.3-beta.25 plan phase 4: `provider`, whose
 * account it is (absent: Claude Code's): a Codex account's tab names it by
 * `providerAccountId` and runs Codex's own device sign-in there.
 */
export function openHostSignInTab(machine: HostMachineRef, profileId: string, provider?: ProviderId): { ok: true; sessionId: string } | { ok: false; why: string } {
  const config = signInConfigFor(machine, useConfigStore.getState().configs)
  const where = machineLabel(machine)
  if (!config?.sshConfig) {
    return { ok: false, why: `No saved SSH config that the session helper can use reaches ${where}, so no sign-in tab can open there. Save one for it (no container), then try again.` }
  }
  const s = config.sshConfig
  const id = generateId()
  useSessionStore.getState().addSession({
    id,
    label: hostSignInTabLabel(where, hostAccountName(profileId, provider)),
    workingDirectory: '',
    model: '',
    // The default colour of tabs the app opens itself (as useReauthAccount).
    color: '#89B4FA',
    status: 'idle',
    createdAt: Date.now(),
    sessionType: 'ssh',
    shellOnly: true,
    transient: true,
    ...(signsInByRegistry(provider)
      // Its spawn is a Codex one, which carries its options (none is used by a sign-in).
      ? { provider, providerAccountId: profileId, codexOptions: config.codexOptions ?? { permissionsPreset: 'read-only' as const } }
      : { provider: DEFAULT_PROVIDER_ID, profileId }),
    remoteAccountSignIn: true,
    sshConfig: {
      host: s.host,
      port: s.port,
      username: s.username,
      remotePath: s.remotePath,
      hasPassword: s.hasPassword,
      remoteOs: s.remoteOs,
      detachable: false,
    },
  })
  goToSession(id)
  return { ok: true, sessionId: id }
}

/** The fields of a tab that decide whether it is a sign-in tab, and whose. */
export interface SignInTabFields {
  remoteAccountSignIn?: true
  provider?: ProviderId
  profileId?: string
  providerAccountId?: string
  /** A sign-in tab on this computer (signInBanner.ts signInTabStartsClaude). */
  needsLogin?: boolean
  shellOnly?: boolean
  sessionType?: string
}

/**
 * Plan 2.1.3-beta.32 (L9.3): the Claude account a sign-in tab signs in (its
 * profile id), or null for every other tab. A sign-in tab of a registry
 * account (signsInByRegistry) is null too: its sign-in address is not on
 * claude.ai, so it never takes a Claude account's window (signInLinkDoor
 * sends it to main's door by its registry id instead).
 */
export function signInTabProfile(s: SignInTabFields | null | undefined): string | null {
  if (!s || s.remoteAccountSignIn !== true || signsInByRegistry(s.provider)) return null
  return typeof s.profileId === 'string' && PROFILE_ID_RE.test(s.profileId) ? s.profileId : null
}

/** Where a sign-in tab's links go: main's door, for a Claude account
 *  profile's sign-in tab on another machine, an account the provider
 *  registry holds, or a sign-in tab on this computer. */
export type SignInLinkDoor = { kind: 'profile'; id: string } | { kind: 'registry'; id: string } | { kind: 'local'; id: string }

/**
 * The sign-in guard (owner, 12 Dec 2026): the account door a tab's links go
 * to, or null for every other tab. A sign-in tab on another machine of a
 * Claude account (signInTabProfile) or of a registry account (its registry
 * id), and a sign-in tab on this computer (signInTabStartsClaude: its
 * profile id, as `local`). Main opens the CLI's sign-in address of a Claude
 * account's tab on another machine in that account's own window, and every
 * other link, a tab on this computer's included, in a private window of the
 * default browser.
 */
export function signInLinkDoor(s: SignInTabFields | null | undefined): SignInLinkDoor | null {
  if (!s) return null
  const profile = signInTabProfile(s)
  if (profile) return { kind: 'profile', id: profile }
  if (s.remoteAccountSignIn === true && signsInByRegistry(s.provider)) {
    return isWebSessionAccountId(s.providerAccountId) ? { kind: 'registry', id: s.providerAccountId } : null
  }
  if (signInTabStartsClaude(s) && typeof s.profileId === 'string' && PROFILE_ID_RE.test(s.profileId)) return { kind: 'local', id: s.profileId }
  return null
}

/**
 * Open a link a tab's terminal shows, past the terminal's one door
 * (terminalLinks.ts openTerminalLink: http and https only). A sign-in tab's link goes
 * to main's account door (signInLinkDoor): the CLI's sign-in address of a
 * Claude account's tab on another machine opens in that account's own
 * window, on its own partition, and any other link, every link of a sign-in
 * tab on this computer included, in a private window of the default browser,
 * so the browser's session for another account does not take the sign-in.
 * Where main could only open the normal browser, the tab's toast
 * says so with its one short reason. A sign-in tab's account door takes https
 * only (main checks), so an http address there asks no door and says Not
 * opened. Every other tab's link goes to main's terminal-link channel with
 * the terminal's id (main opens http and https, and nothing of this
 * computer's own printed on another machine), and a link that did not open is
 * said in the tab's toast (sayLinkNotOpened). A door that fails, or answers
 * that it did not open the link (a request it refused), sends it to the
 * system browser instead, so a click is never silently lost.
 */
export function openHostTabLink(sessionId: string, href: string): void {
  const api = window.electronAPI
  const tab = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  const door = signInLinkDoor(tab)
  const web = api?.accountWeb
  const toDoor = door?.kind === 'registry' ? web?.openRegistrySignInLink : door?.kind === 'local' ? web?.openLocalSignInLink : web?.openSignInLink
  if (door && typeof toDoor === 'function') {
    // The account's door stays https only: an http address asks no door.
    if (!/^https:/i.test(href)) { sayLinkNotOpened(sessionId); return }
    const toSystem = (): void => { void api.shell.openExternal(href) }
    void Promise.resolve(toDoor(door.id, href)).then((r) => {
      if (r?.ok === true) {
        if (r.via === 'system' && typeof r.reason === 'string' && r.reason) {
          usePasteHintStore.getState().notify(sessionId, { text: NORMAL_WINDOW_WORD, hint: [r.reason], title: r.reason, tone: 'info', ms: TOAST_MS.paste })
        }
        return
      }
      console.warn('[hostSignIn] the account\'s door did not open a sign-in tab\'s link; the system browser opens it')
      toSystem()
    }, toSystem)
    return
  }
  const toTerminal = api?.shell?.openTerminalLink
  if (typeof toTerminal !== 'function') { sayLinkNotOpened(sessionId); return }
  void Promise.resolve(toTerminal(href, sessionId)).then((answer) => {
    if (answer?.opened === true) return
    sayLinkNotOpened(sessionId, answer?.opened === false ? answer.why : 'refused')
  }, () => sayLinkNotOpened(sessionId))
}

/**
 * A link clicked in a terminal that did not open, said once in the tab's own
 * toast (MACU42 pull request 1): "On the other machine" for an address of this
 * computer printed in a session on another machine, "Not opened" for any other
 * reason. Never silence. `ptyId` is the terminal's: a partner terminal's
 * notice goes to its tab.
 */
export function sayLinkNotOpened(ptyId: string, why: TerminalLinkWhy = 'refused'): void {
  const tabId = parentOfPartnerPtyId(ptyId) ?? ptyId
  const away = why === 'other-machine'
  usePasteHintStore.getState().notify(tabId, {
    text: away ? TOAST_WORDS.linkOtherMachine : TOAST_WORDS.linkNotOpened,
    title: away ? 'Not opened here: the address is that machine\'s own' : undefined,
    tone: 'info',
    ms: TOAST_MS.paste,
  })
}

/** How a sign-in tab ends (D49): it closes, or it stays with one reason line. */
export type SignInTabEnd = { close: true } | { close: false; reason: string }

/**
 * PURE (plan 2.1.3-beta.32, D49): a sign-in tab closes itself, with its card,
 * when its sign-in program ended with exit code 0 AND the machine then reads
 * the account as signed in there. Any other end keeps it open, with the
 * account's own word (account-state-words.ts, D54): "Not signed in", "Other
 * account" (a sign-in as another account: never silent), "Not read". Decided
 * on the code main recorded and the machine's reading, never on screen text.
 */
export function signInTabEnd(exitCode: number | undefined, state: HostSignInState): SignInTabEnd {
  if (exitCode === 0 && hostLaunchable(state)) return { close: true }
  const words = ACCOUNT_STATE_WORDS[state as AccountMachineState] ?? ACCOUNT_STATE_WORDS['not-read']
  return { close: false, reason: words.label }
}

/**
 * A sign-in tab's end, as main's sign-in-ended notice tells it (D49): close
 * the tab and its card, or say its one reason line in its terminal, after
 * the exit line. Only the sign-in tab the notice names, for the account it
 * names; any other tab is never touched. 'none' when there is no such tab.
 *
 * Only the run that ended, too ('running': nothing is done). A Restart keeps
 * the tab's id and starts its next run (its record's ptyExited cleared, a new
 * spawn tracked) while main still reads the machine for the run it replaced,
 * so that run's notice can come in over a live run. Main's own exit reaches
 * the renderer before its notice (the notice waits on a read of the machine),
 * so a run that really ended reads ptyExited here; one that will start again
 * on its own keeps its spawn tracked (TerminalView markExited keepTracker).
 * A live run is never told it ended (helper-pty.ts: a replaced run's view
 * never hears the old run's exit).
 */
export function settleHostSignInTab(n: { sessionId: string; profileId: string; state: HostSignInState; exitCode?: number }): 'closed' | 'kept' | 'running' | 'none' {
  const tab = useSessionStore.getState().sessions.find((s) => s.id === n.sessionId)
  if (!tab || tab.remoteAccountSignIn !== true || (tab.profileId ?? tab.providerAccountId) !== n.profileId) return 'none'
  if (tab.ptyExited !== true || hasSpawned(tab.id)) return 'running'
  const end = signInTabEnd(n.exitCode, n.state)
  if (end.close) {
    closeSessionBatch([tab.id])
    return 'closed'
  }
  // The terminal's own exit line, with the code, is already there.
  reportSpawnEnd(tab.id, `\x1b[90m[${end.reason}]\x1b[0m`)
  return 'kept'
}
