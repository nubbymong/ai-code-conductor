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
import { PROFILE_ID_RE } from '../../shared/account-web-session'
import { ACCOUNT_STATE_WORDS, type AccountMachineState } from '../../shared/account-state-words'
import { closeSessionBatch } from './closeSessionBatch'
import { reportSpawnEnd } from './spawnEndNotice'
import { hasSpawned } from '../ptyTracker'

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
}

/**
 * Plan 2.1.3-beta.32 (L9.3): the Claude account a sign-in tab signs in (its
 * profile id), or null for every other tab. A sign-in tab of a registry
 * account (signsInByRegistry) is null too: its sign-in address is not on
 * claude.ai, so it opens in the system browser as before.
 */
export function signInTabProfile(s: SignInTabFields | null | undefined): string | null {
  if (!s || s.remoteAccountSignIn !== true || signsInByRegistry(s.provider)) return null
  return typeof s.profileId === 'string' && PROFILE_ID_RE.test(s.profileId) ? s.profileId : null
}

/**
 * Open a link a tab's terminal shows, past the terminal's one door
 * (terminalLinks.ts openTerminalLink: https only). A sign-in tab's link goes
 * to main's account door (accountWeb.openSignInLink): the CLI's sign-in
 * address opens in that account's own window, on its own partition, so the
 * browser's session for another account cannot take the sign-in (planning
 * #550); main sends any other link to the system browser. Every other tab's
 * link opens in the system browser. A door that fails, or answers that it
 * did not open the link (a request it refused), sends it to the system
 * browser instead, so a click is never silently lost.
 */
export function openHostTabLink(sessionId: string, href: string): void {
  const api = window.electronAPI
  const tab = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
  const profileId = signInTabProfile(tab)
  const toAccount = api?.accountWeb?.openSignInLink
  if (profileId && typeof toAccount === 'function') {
    const toSystem = (): void => { void api.shell.openExternal(href) }
    void Promise.resolve(toAccount(profileId, href)).then((r) => {
      if (r?.ok === true) return
      console.warn('[hostSignIn] the account\'s door did not open a sign-in tab\'s link; the system browser opens it')
      toSystem()
    }, toSystem)
    return
  }
  void api?.shell?.openExternal(href)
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
