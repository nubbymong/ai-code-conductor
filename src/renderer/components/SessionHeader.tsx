import React from 'react'
import { Session, useSessionStore } from '../stores/sessionStore'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../shared/identity-colors'
import { DEFAULT_PROVIDER_ID, unavailableAssistantOf, type ProviderId } from '../../shared/providers/ids'
import { tryGetRendererProvider } from '../providers/core'
import { assistantName } from '../provider-names'
import { useResolvedTheme } from '../hooks/useThemeController'
import { useRegionTypography } from '../hooks/useTypography'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { sshMappedProfileId } from '../utils/sessionLaunch'
import { useAccountAuthStore, claudeCodeNotChecked, type AccountAuthStatus } from '../stores/accountAuthStore'
import { useClaudeOff } from '../lib/claudeOff'
import { useSettingsStore } from '../stores/settingsStore'
import { resolveAccountName, resolveAccountNameByEmail, middleTruncateEmail } from '../../shared/account-chip-color'
import { chipColourKeyForEmail, cliSignInOf, cliSignInPart, machineOwnAccountName, nameByEmail, switchHover } from '../utils/accountChip'
import { claudeCliHere, codexCliHere } from '../utils/cliSignIn'
import { useCliSignInMachines } from '../hooks/useCliSignInMachines'
import { providerAccountActions, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { BrandMark } from './BrandMark'
import { ContainerGlyph, containerBadgeTitle, PERSISTENT_TITLE, ProviderMark, throughHelperTitle } from './sidebar/Badges'
import { containerNameOf, resolveTransportBadge } from './sidebar/transportBadge'
import { useRestartSession } from '../hooks/useRestartSession'
import { ASK_LABEL } from '../lib/askConductor'
import { sshAuthGiveUpMemory } from '../stores/sshAuthGiveUp'
import { useThroughHelper } from '../hooks/useThroughHelper'
import { REMOTE_ACCOUNT_NOT_SHOWN_LABEL, REMOTE_ACCOUNT_NOT_SHOWN_TITLE } from '../lib/remoteHelperAccountText'
import { dotOf, headerLampStyle, headerLineStyle, linkSay, useTabLinkStore } from '../stores/tabLinkStore'
import { standingIn, tabMachineIn, useReachStore } from '../stores/reachStore'
import { Cap, CapAction, CapLogo, CapPart, CapSkeleton, type CapState } from './ui/Cap'
import { CardGlyph, HarnessGlyph } from './sidebar/Badges'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { useGitHubStore } from '../stores/githubStore'
import { trackUsage } from '../stores/tipsStore'
import GitHubSetupDialog from './github/GitHubSetupDialog'
import { openSwitchMenu, useSwitchMenuStore } from './switch-account/switchMenuStore'
import { addressWhereNamedAlike } from './switch-account/useSwitchNext'
import { useHelperTabHost } from '../hooks/useHelperTabHost'
import { useProviderAccountChip, useSwitchAccountItems, useSessionAccountAddress } from '../hooks/useAccountChip'
import { canSwitchAccountForSession } from '../utils/sessionLaunch'
import { sessionProviderAccount } from '../utils/accountChip'
import { codexWebActionAccountId, showClosedSignIn } from '../lib/claude-web-targets'
import { useCodexWebStore } from '../stores/codexWebStore'
import { useHeldLinkStore } from '../utils/heldLink'
import { APP_NAME } from '../../shared/app-name'

interface Props {
  session: Session
}

/** The Past discussions pill (the approved "Ask Conductor with mods" v2,
 *  .ac-head-past): 18 px high, 10 px semibold, the secondary text colour on
 *  an 8% wash with a 1 px inset line; the primary colour on a 14% wash on
 *  hover. */
const ASK_PAST_PILL_CLASS = 'inline-flex items-center gap-[5px] h-[18px] pl-[7px] pr-2 rounded-full border-0 text-[10px] leading-[18px] font-semibold whitespace-nowrap shrink-0 focus-ring transition-colors text-[var(--text-secondary)] bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] hover:text-[var(--text-primary)] hover:bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)]'

/** An assistant's mark before a session's name: every assistant wears one but one whose package says it does not
 *  (Claude Code: its headers stay unmarked, the approved Ask Conductor provider mockup). */
function HeaderMark({ provider }: { provider: ProviderId | undefined }) {
  const own = tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)
  if (!own || own.headerMark === false) return null
  return <ProviderMark providerId={own.id} size={16} title={assistantName(own.id)} />
}

/**
 * The left half of the header for the Ask Conductor session: the app monogram
 * and a fixed title. 2.1.3-beta.34 (the approved "Ask Conductor with mods"
 * v2): no sentence under the title. The right half (account/auth pills,
 * notes, tip) is shared with every other session, which is where requirement
 * "account chip" is met.
 */
function AskHeaderLead({ session }: { session: Session }) {
  const { restart } = useRestartSession(session)
  return (
    <>
      <BrandMark className="w-6 h-6 shrink-0" />
      {/* P4.3: an Ask session wears its assistant's mark as that assistant's
          session headers do. */}
      <HeaderMark provider={session.provider} />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
          {ASK_LABEL}
        </span>
      </span>
      {/* The ordinary "pick an older conversation" path, not a second mechanism:
          a Restart that opens the resume picker. Asked for outright, because
          only Claude's plain Restart opens it; a Codex one carries on with the
          conversation the tab is on (canvas F7; P4.3). */}
      {/* 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2, .ac-head-past):
          an 18 px neutral pill, not a brand-tinted button. */}
      <button
        type="button"
        data-ux-id="ask-band-history"
        onClick={() => restart(undefined, { pickConversation: true })}
        className={ASK_PAST_PILL_CLASS}
        style={{ boxShadow: 'inset 0 0 0 1px var(--border-strong)' }}
        title="Reopen an earlier Ask Conductor conversation"
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="block shrink-0" aria-hidden>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 4v4h4" /><path d="M12 8v4l3 2" />
        </svg>
        Past discussions
      </button>
    </>
  )
}

/*
 * A Codex session's conversation caret (canvas F7; from 2.1.3-beta.34 it kept
 * only "Pick a conversation") is gone (CXF38 part 2, 2.1.3-beta.38; the
 * owner: "pick a conversation this is a divergence from what claude has").
 * Pick a conversation is one choice inside the status line's Restart warning
 * (components/RestartControl.tsx), for the tabs the caret was on; the Codex
 * CLI part has Claude's refresh in its place (CodexGroup).
 */

/**
 * Click-to-edit session "work name" for the active session. Shows the current
 * display name (customName || label); clicking swaps to an input that commits
 * on Enter/blur and cancels on Esc. Blank commit reverts to the config label.
 *
 * Uses LOCAL edit state (not the store's renamingSessionId, which drives the
 * tab-bar editor) so triggering rename from the tab/F2 doesn't also pop an
 * editor open here — each surface opens independently, all writing customName.
 */
function SessionNameField({ session }: { session: Session }) {
  const renameSession = useSessionStore((s) => s.renameSession)
  const [editing, setEditing] = React.useState(false)
  const name = session.customName?.trim() || session.label
  const ref = React.useRef<HTMLInputElement>(null)
  const doneRef = React.useRef(false)

  React.useEffect(() => {
    if (!editing) return
    doneRef.current = false
    const el = ref.current
    if (el) { el.focus(); el.select() }
  }, [editing])

  if (editing) {
    return (
      <input
        ref={ref}
        type="text"
        defaultValue={name}
        maxLength={80}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') { doneRef.current = true; renameSession(session.id, (e.currentTarget as HTMLInputElement).value); setEditing(false) }
          else if (e.key === 'Escape') { doneRef.current = true; setEditing(false) }
        }}
        onBlur={(e) => {
          if (doneRef.current) return
          doneRef.current = true
          renameSession(session.id, (e.currentTarget as HTMLInputElement).value)
          setEditing(false)
        }}
        className="min-w-0 max-w-[240px] bg-transparent outline-none border-b border-current text-text text-xs font-medium"
        aria-label="Session name"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title={`${name} — click to rename`}
      className="max-w-[240px] truncate text-xs font-medium text-text hover:text-mauve transition-colors focus-ring rounded px-0.5"
    >
      {name}
    </button>
  )
}

// ── The right side: the session's joined groups ────────────────────────────
//
// 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 24, and the
// owner's direction of 2026-12-09, quoted: "We can adopt same approach for
// claude.ai and claude code, github as well can get a logo and
// account/watchdog can be in an aicc seciotn there too?"; built as the
// approved "Sidebar and title bar" mockup v8 draws it, canvas
// 5b62f2d2c19a90a247b94b0e): the same joined groups as the title bar, one
// capsule each, led by a logo (ui/Cap.tsx, styles.css .cap). In this order
// in every tab (2.1.3-beta.37, UXS1; the owner, 2026-12-12, quoted: "inside a
// session lets always have the aicc statues followed by harness folowed by
// connection followed by fithub) obvosly for local thats same order minus the
// connection. We could keep a local pill as well now for consistency
// especially since they are held by helper."):
//   [the app | account | Watchdog]       the account it runs as, its Watchdog
//   [Claude | claude.ai | Claude Code]   a Claude tab's sign-ins (refresh kept)
//   [Codex | chatgpt.com | Codex CLI]    a Codex session's, its Restart menu kept
//   [SSH | machine]                      an SSH tab's connection, by how it is kept
//   [Local | This computer]              a local tab's, Local-Persistent while
//                                        the session helper here holds it
//   [GitHub | GitHub]                    every tab but Ask Conductor's
// Ask Conductor's header has the app's group alone. Every part keeps its
// state dot; a part that needs the user shows it by its dot and its one
// action, with no sentence (a reason is its hover). One row: the groups never
// wrap and never move the terminal.

const REFRESH_GLYPH = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" /></svg>
)
const GITHUB_GLYPH = (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
)

/** A claude.ai sign-in's reason, when main gave none. */
const SIGN_IN_DID_NOT_FINISH = 'the sign-in did not finish'
const SIGN_IN_COULD_NOT_START = 'the sign-in could not start'

/** The app's own group: its logo, then the account and the Watchdog. */
function AiccGroup({ children }: { children: React.ReactNode }) {
  return (
    <Cap label={APP_NAME} testId="session-group-aicc">
      <CapLogo brand="aicc"><BrandMark /></CapLogo>
      {children}
    </Cap>
  )
}

/** The account part: its colour as its dot, its name; it opens the Switch
 *  account list where the session can switch (the status line's account does
 *  the same, lane V1). */
function AccountPart({ name, colour, title, switchTitle = 'Switch account', sessionId, switchable, s }: {
  name: React.ReactNode
  colour?: string
  /** Its hover where it opens nothing. */
  title: string
  /** Its hover where it opens the list: the account's address, then what the
   *  press does (switchHover). */
  switchTitle?: string
  sessionId: string
  switchable: boolean
  s?: CapState
}) {
  // 2.1.3-beta.44: the one Switch account list, under this account.
  const open = useSwitchMenuStore((m) => m.open?.sessionId === sessionId && m.open.from === 'head')
  // While the tab is not live the account takes no press, as the status line's.
  const press = (el: HTMLElement, keys: boolean) => {
    if (!useTabLinkStore.getState().links[sessionId]) openSwitchMenu(sessionId, 'head', el, keys)
  }
  return (
    <CapPart
      name={name}
      s={s}
      dot={colour ? <span className="cap-dot cap-acct" style={{ '--acct': colour } as React.CSSProperties} aria-hidden /> : undefined}
      title={switchable ? switchTitle : title}
      testId="session-pill-account"
      onPress={switchable ? (e) => press(e.currentTarget, e.detail === 0) : undefined}
      onKeyDown={switchable ? (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        press(e.currentTarget, true)
      } : undefined}
      hasPopup={switchable ? 'dialog' : undefined}
      expanded={switchable ? open : undefined}
      door={switchable ? `head-${sessionId}` : undefined}
    />
  )
}

/**
 * How long the SSH-account loading bar waits for identity before giving up.
 *
 * A loading bar that never resolves is worse than blank (the bottom bar's own
 * rule — see RateLimitBarPending / PendingDot in MultiAccountStatusline).
 * First-connect priming makes identity arrive within a couple of ticks in the
 * normal case, so this only covers the pathological "no account will ever
 * come" session (a bare SSH host that never reports one), where after this
 * bound the header falls back to its groups without the account.
 */
const SSH_AUTH_PENDING_GIVE_UP_MS = 20_000

/**
 * FIX (owner request, 2026-09-01), drawn as the mockup v8's Loading state
 * since 2.1.3-beta.33: while an SSH Claude session's identity is still in
 * flight — no reported remote email AND no mapped local profile yet — the
 * account part is a loading bar and the sign-in parts are grey dots, so the
 * user reads "coming" rather than "nothing".
 *
 * The PARENT switches branches the instant identity arrives — this component
 * unmounts and the real parts render — so this owns only the GIVE-UP: after
 * SSH_AUTH_PENDING_GIVE_UP_MS from first render it draws nothing.
 *
 * The give-up is remembered PER SESSION outside the component
 * (sshAuthGiveUpMemory): this is keyed by session.id, so re-activating a
 * chronically identity-less session remounts it — without the memory that
 * meant a fresh 20s wait on every tab switch back. A remembered give-up
 * renders the fallback immediately; the memory is cleared when identity
 * arrives (parent effect) or the session is removed.
 */
function SshAuthPending({ sessionId, watchdog }: { sessionId: string; watchdog: React.ReactNode }) {
  const [gaveUp, setGaveUp] = React.useState(() => sshAuthGiveUpMemory.has(sessionId))
  React.useEffect(() => {
    if (sshAuthGiveUpMemory.has(sessionId)) return
    const t = setTimeout(() => {
      sshAuthGiveUpMemory.markGaveUp(sessionId)
      setGaveUp(true)
    }, SSH_AUTH_PENDING_GIVE_UP_MS)
    return () => clearTimeout(t)
  }, [sessionId])
  if (gaveUp) return watchdog ? <AiccGroup>{watchdog}</AiccGroup> : null
  return (
    <span className="contents" role="status" aria-label="Loading account" data-testid="session-auth-pending">
      <AiccGroup>
        <CapPart name={<CapSkeleton />} s="wait" testId="session-pill-account-pending" />
        {watchdog}
      </AiccGroup>
      <Cap label="Claude" testId="session-group-claude">
        <CapLogo harness="claude"><HarnessGlyph harness="claude" /></CapLogo>
        <CapPart name="claude.ai" s="wait" />
        <CapPart name="Claude Code" s="wait" />
      </Cap>
    </span>
  )
}

/**
 * The SSH group: how the connection is kept, then the machine by its own name
 * (L5's machineLabel: never a session's or a config's; the host it was started
 * on until the machines are read), the address on hover. THREE kinds (phase 6,
 * the same truth table the sidebar badges read): the teal container mark when
 * claude runs a hop deeper inside a container, the link and SSH in green when
 * the session is tmux-wrapped or kept by the session helper until it is ended
 * (the hover says which), SSH alone otherwise. The machine's dot is its
 * tab's link: grey while it re-attaches or restarts, red when it is off, and
 * never green after a start that main refused before it connected (dotOf: a
 * ring). A start that failed at its hold is red for a machine that was not
 * reached and a ring for one that answered and refused. A tab that waits for
 * its machine reads by main's view of it (reachDot): Reconnecting and Checking
 * amber, Unreachable red, Needs Check amber, Disconnected red, Ended a ring.
 */
function SshGroup({ session }: { session: Session }) {
  const ssh = session.sshConfig
  // A tab through the session helper on its machine (text smoke #39): its own title.
  const throughHelper = useThroughHelper(session.id, session.sessionType === 'ssh' && !!ssh)
  const machineName = useHostAccountsStore((s) => {
    const m = ssh ? sessionMachine(session, s.machines) : undefined
    return m ? machineLabel(m) : undefined
  })
  const machineDid = useHostAccountsStore((s) => (ssh ? sessionMachine(session, s.machines)?.did : undefined))
  const link = useTabLinkStore((s) => s.links[session.id])
  const nothing = useTabLinkStore((s) => s.nothing[session.id])
  const standing = useReachStore((s) => standingIn(s.view, session.id))
  const machineState = useReachStore((s) => tabMachineIn(s.view, session.id, machineDid)?.state)
  if (!ssh) return null
  const keptByHelper = session.remoteVia === 'helper'
  const kind = resolveTransportBadge({
    isSsh: session.sessionType === 'ssh',
    ssh,
    persistent: session.sshTmuxPersistent === true || keptByHelper,
  })
  const container = kind === 'container' ? containerNameOf(ssh) : undefined
  const persistent = kind === 'persistent'
  const title = kind === 'container'
    ? containerBadgeTitle(container)
    : persistent
      ? keptByHelper
        ? PERSISTENT_TITLE.helper
        : 'This remote session runs inside tmux — a dropped connection stays alive and reconnecting resumes it in place.'
      : throughHelper
        // Held by a connection kept open for it, or not kept.
        ? throughHelperTitle({ anchored: session.remoteAnchored === true, notKept: session.remoteNotKept === true })
        : 'Remote session over SSH; a dropped connection ends it.'
  const address = `${ssh.username}@${ssh.host}`
  const machine = machineName ?? ssh.host
  const group = (
    <Cap label={kind === 'container' ? 'Container over SSH' : persistent ? 'SSH-Persistent' : 'SSH'} title={title} testId="ssh-connection-pill">
      <CapLogo conn={kind === 'container' ? 'box' : persistent ? 'pssh' : 'ssh'} testId="ssh-connection-kind">
        {kind === 'container' ? <ContainerGlyph size={10} /> : <>{persistent && <CardGlyph name="link" />}<span>SSH</span></>}
      </CapLogo>
      {/* A tab that cannot open here runs nothing: the hollow ring of a refused start, whatever main says of its machine. */}
      <CapPart name={machine} s={unavailableAssistantOf(session) === undefined ? dotOf(link, nothing, { standing, machine: machineState }) : 'off'} title={`${machine}, ${address}`} testId="ssh-machine" />
    </Cap>
  )
  // The persistent and container variants also answer to their legacy hooks
  // (`ssh-persistent-pill` / `ssh-docker-pill`). One node can't carry two
  // data-testids, so a display:contents wrapper (no layout box of its own)
  // carries the second hook around the group; `ssh-connection-pill` stays on
  // the group itself in ALL THREE states.
  const legacyHook = kind === 'container' ? 'ssh-docker-pill' : persistent ? 'ssh-persistent-pill' : undefined
  return legacyHook ? <span className="contents" data-testid={legacyHook}>{group}</span> : group
}

/**
 * A local tab's group while the session helper on this computer holds it. It
 * says only what holds for every kept tab: what survives differs by kind (an
 * agent session is ended at a crash, session-helper/manager.ts, and an app
 * update keeps it for its tab only where that is wired), so no survival claim.
 * A normal quit ends it (SessionHelperManager.shutdown ends every terminal
 * through the helper).
 */
const LOCAL_PERSISTENT_TITLE = 'Local-Persistent: held by the session helper on this computer; a dropped link waits for Reconnect, and a quit ends it.'
/** A local tab's group otherwise. */
const LOCAL_TITLE = 'Local session on this computer; an app update or a crash ends it.'

/**
 * 2.1.3-beta.37 (UXS1): the Local group, a local tab's connection group,
 * built as the SSH group is: this computer's mark (the one the sidebar's
 * cards and the command bar draw, CardGlyph 'here') and Local, then one
 * part, this computer's name (asked for at setup, Settings, Local Machine
 * Name) or "This computer" without one, its dot its tab's link. While the session helper on this computer
 * holds the tab's terminal (main says so on pty:heldLink, utils/heldLink.ts,
 * from its attach until it is over), the group is Local-Persistent, as an
 * SSH tab the helper keeps is SSH-Persistent: the link mark, in green, and
 * the reason on its hover. A Terminal only tab has it too.
 */
function LocalGroup({ session }: { session: Session }) {
  const kept = useHeldLinkStore((s) => !!s.tabs[session.id])
  const link = useTabLinkStore((s) => s.links[session.id])
  const nothing = useTabLinkStore((s) => s.nothing[session.id])
  const name = useSettingsStore((s) => s.settings.localMachineName?.trim())
  return (
    <Cap label={kept ? 'Local-Persistent' : 'Local'} title={kept ? LOCAL_PERSISTENT_TITLE : LOCAL_TITLE} testId="local-connection-pill">
      <CapLogo conn={kept ? 'plocal' : 'local'} testId="local-connection-kind">
        {kept && <CardGlyph name="link" />}
        <CardGlyph name="here" />
        <span>Local</span>
      </CapLogo>
      <CapPart name={name || 'This computer'} s={unavailableAssistantOf(session) === undefined ? dotOf(link, nothing) : 'off'} title={name ? `This computer, ${name}` : 'This computer'} testId="local-machine" />
    </Cap>
  )
}

/**
 * #605: the session's live watchdog auto-retry state, as a part of the app's
 * group: its dot green with every check on, amber and "partial" with some,
 * a ring with none.
 *
 * Nothing when no watcher is armed for this session -- the master switch is
 * off, or it is a session type that never arms one (shell-only, an SSH Codex
 * session, Ask). An absent part is the honest reading of "no watchdog here",
 * and beats an "off" part on every session in a workspace with the feature
 * turned off. `checks` absent on an armed session (a state pushed by an older
 * main) reads as all-on, matching that build's behaviour. P3.10 round 1 (S1):
 * only the checks the session's CLI has count (`unavailable` lists the
 * others: Codex has no safeguard message), so a Codex session with every
 * check it has on reads green, as a Claude one does.
 */
const WATCHDOG_CHECK_WORDS = { rateLimit: 'rate-limit resume', overload: 'API overload', safeguard: 'safeguard' } as const
/**
 * P3.10 round 2 (R1): the part reads the session's LIVE watchdog state from
 * the store, not the record the header was handed. The shell hands the header
 * a session copy refreshed only on structural changes (structuralSessionsEqual),
 * and `watchdog` is deliberately not structural (it changes with every
 * incident), so the handed copy went stale: the part appeared only after some
 * other structural change (a tab closed), and a check switched off left it
 * reading on (the P3.10 VM run; the same path for a Claude and a Codex
 * session). The handed copy stands in only while the store has no such
 * session.
 */
function useWatchdogPart(session: Session): React.ReactNode {
  const watchdog = useSessionStore((s) => {
    const live = s.sessions.find((x) => x.id === session.id)
    return live ? live.watchdog : session.watchdog
  })
  // Presence of the state IS the armed signal: main pushes one only for a
  // session it actually watches, and clears it on teardown.
  if (!watchdog) return null
  const checks = watchdog.checks
  const unavailable = new Set(watchdog.unavailable ?? [])
  const has = (['rateLimit', 'overload', 'safeguard'] as const).filter((k) => !unavailable.has(k))
  const total = has.length
  const on = has.filter((k) => (checks ? checks[k] : true)).length
  const all = total > 0 && on === total
  const title = all
    ? `Watchdog auto-retry is on for this session (${has.map((k) => WATCHDOG_CHECK_WORDS[k]).join(', ')}). Right-click the session to change it.`
    : on === 0
      ? 'Watchdog auto-retry is off for this session — it still reports a sleeping session, but never types. Right-click the session to change it.'
      : `Watchdog auto-retry is partly on for this session (${on} of ${total} checks). Right-click the session to change it.`
  return <CapPart name="Watchdog" s={all ? 'ok' : on === 0 ? 'off' : 'warn'} word={!all && on > 0 ? 'partial' : undefined} title={title} testId="session-pill-watchdog" />
}

/**
 * The Claude group: claude.ai and Claude Code (with its refresh), for a LOCAL
 * Claude session and an SSH session whose remote account maps to a local
 * profile: the claude.ai / Claude Code checks are local-profile-scoped, so
 * once a remote session is mapped to a local profile the same group applies
 * (harmonise-remote). `status` is the accountAuthStore entry for `profileId`.
 *
 * As the mockup v8 draws it: a green dot is all good, with no word. claude.ai
 * not connected is its amber dot and Sign in; expired is tinted, says
 * "expired" and offers Sign in. Claude Code signed out is its ring and the
 * quiet "signed out". Until the first read both are grey dots.
 *
 * 2.1.3-beta.42 (PARI42 PR 5, D7): claude.ai is this computer's web session of the
 * account, wherever the session runs. Claude Code's part says whether the CLI is
 * signed in WHERE THE SESSION RUNS (cliSignInOf): this computer's state for a
 * session here, the machine's last read for a session on a machine, never this
 * computer's. On a machine it has no refresh: no door reads a machine's accounts
 * from here, so the dot is main's last read, and says Not read when there is none.
 */
function ClaudeGroup({ session, status, profileId, refresh }: {
  session: Session
  status: AccountAuthStatus | undefined
  profileId: string
  refresh: (profileId: string, opts?: { force?: boolean }) => Promise<void>
}) {
  // Until the FIRST successful read (fetchedAt set) the status is UNKNOWN — the
  // very first render precedes the fetch effect, and a failed first fetch leaves
  // no result either. Never paint "signed out"/"not connected" for unknown: a
  // grey dot while pending and "unknown" (error in the tooltip) after a failure.
  // A not-checked answer (WP2) is a known answer too: it has no fetchedAt,
  // so the next refresh asks again, but its claude.ai half stands.
  const known = status?.fetchedAt !== undefined || !!status?.cliNotChecked
  const pending = !known && !status?.error
  // WP2: Claude Code switched off (or main did not check): the Claude Code
  // part says so, never "signed out" -- nothing was asked, so nothing is
  // known either way.
  const claudeOff = useClaudeOff()
  const codeOff = claudeCodeNotChecked(status, claudeOff)
  const cli = cliSignInOf(session, claudeCliHere(status, claudeOff), useCliSignInMachines())
  const onMachine = cli.place === 'machine'
  const code = cliSignInPart(cli.kind)
  const web = status?.web
  const errorSuffix = status?.error ? ` — could not read status: ${status.error}` : ''
  const unknownWord = pending ? undefined : 'unknown'
  const aiS: CapState = !known ? 'wait' : web === 'active' ? 'ok' : 'warn'
  const askSignIn = known && web !== 'active'
  const codeWord = cli.kind === 'not-checked' ? codeOff?.word : code.word
  const where = cli.machine ?? 'its machine'
  const codeTitle = onMachine
    ? (cli.kind === 'not-read' ? `Claude Code sign-in on ${where} was not read`
      : cli.kind === 'pending' ? `Claude Code sign-in on ${where} is not read yet`
      : cli.kind === 'other-account' ? `Claude Code on ${where} is signed in as another account`
      : `Claude Code sign-in on ${where}, as its last read found it`)
    : codeOff ? `Claude Code sign-in for this session's account was not checked: ${codeOff.reason}` : `Claude Code sign-in for this session's account${errorSuffix}`
  const doRefresh = () => { if (profileId) void refresh(profileId, { force: true }) }
  // A sign-in that fails says why on the part's hover (owner rule: nothing
  // fails silently; no sentence on the part). Kept with its profile, so the
  // reason never shows on another account's tab.
  const [failed, setFailed] = React.useState<{ profileId: string; error: string } | null>(null)
  const signInSuffix = failed?.profileId === profileId ? ` — could not sign in: ${failed.error}` : ''
  const signIn = async () => {
    setFailed(null)
    let error: string | null = null
    try {
      const r = await window.electronAPI.accountWeb.signIn(profileId)
      showClosedSignIn(r, session.id, { profileId })
      if (!r.ok) error = r.error
      else if (r.state?.phase === 'failed') error = typeof r.state.error === 'string' && r.state.error ? r.state.error : SIGN_IN_DID_NOT_FINISH
      // A sign-in makes an inactive account active (#910).
      else void useAccountProfilesStore.getState().hydrate()
    } catch {
      error = SIGN_IN_COULD_NOT_START
    }
    if (error) setFailed({ profileId, error })
    try { await refresh(profileId, { force: true }) } catch { /* the last status stands */ }
  }
  return (
    <Cap label="Claude" testId="session-group-claude">
      <CapLogo harness="claude"><HarnessGlyph harness="claude" /></CapLogo>
      <CapPart
        name="claude.ai"
        s={aiS}
        tone={known && web === 'expired' ? 'warn' : undefined}
        word={!known ? unknownWord : web === 'expired' ? 'expired' : undefined}
        title={onMachine ? `claude.ai web session for this account on this computer${errorSuffix}${signInSuffix}` : `claude.ai web session for this session's account${errorSuffix}${signInSuffix}`}
        testId="session-pill-claudeai"
      >
        {askSignIn && <CapAction label="Sign in" onPress={() => { void signIn() }} testId="session-claudeai-sign-in" />}
      </CapPart>
      <CapPart
        name="Claude Code"
        s={code.s}
        tone={code.tone}
        word={codeWord}
        title={codeTitle}
        testId="session-pill-claudecode"
      >
        {!onMachine && (
          <button
            type="button"
            onClick={doRefresh}
            disabled={!!status?.loading}
            title="Refresh auth status"
            aria-label="Refresh auth status"
            className="cap-mini"
            data-testid="session-pill-refresh"
          >
            {REFRESH_GLYPH}
          </button>
        )}
      </CapPart>
    </Cap>
  )
}

/**
 * The Codex group (as the mockup v8 draws a Codex session): chatgpt.com, the account's web
 * session on this computer (its amber dot and Sign in until it is signed in;
 * "expired" and Sign in when it lapsed), then Codex CLI, the account's sign-in
 * as the account list last knew it, with Claude's refresh (CXF38 part 2,
 * 2.1.3-beta.38: the same glyph, class and words as a Claude tab's), which
 * checks both sign-ins again: the CLI's (`codex login status`, the Accounts
 * page's Check sign-in) and chatgpt.com's; held while they run. A tab with no
 * account of this computer to act on has no chatgpt.com part and no refresh
 * (nothing to check: a button that could never act is not drawn).
 */
function CodexGroup({ session }: { session: Session }) {
  const webId = useProviderAccountsStore((s) => codexWebActionAccountId(session, s.snapshot))
  const cliHere = useProviderAccountsStore((s) => sessionProviderAccount(session, s.snapshot)?.lastKnownAuthState)
  // 2.1.3-beta.42 (PARI42 PR 5, D16): where the session runs says it (cliSignInOf), as Claude Code's part does: this computer's
  // last known state of the account for a session here, the machine's last read for one on a machine, on its own sign-in too.
  const signIn = cliSignInOf(session, codexCliHere(cliHere), useCliSignInMachines())
  const cli = cliSignInPart(signIn.kind)
  const cliId = useProviderAccountsStore((s) => sessionProviderAccount(session, s.snapshot)?.id)
  const [checking, setChecking] = React.useState(false)
  const checkingRef = React.useRef(false)
  const doRefresh = async () => {
    if (checkingRef.current || (!cliId && !webId)) return
    checkingRef.current = true
    setChecking(true)
    try {
      await Promise.all([
        cliId ? providerAccountActions.checkSignIn(cliId) : null,
        webId ? useCodexWebStore.getState().refresh(webId) : null,
      ])
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }
  const web = useCodexWebStore((s) => (webId ? s.byAccount[webId]?.status : undefined))
  // A sign-in that failed says why on the part's hover (the store keeps the
  // reason main gave, per account).
  const webError = useCodexWebStore((s) => (webId ? s.errors[webId] ?? null : null))
  // The status is read as the tab comes to the front, as a Claude tab's is.
  React.useEffect(() => { if (webId) void useCodexWebStore.getState().refresh(webId) }, [webId])
  return (
    <Cap label="Codex" testId="session-group-codex">
      <CapLogo harness="codex"><HarnessGlyph harness="codex" /></CapLogo>
      {webId && (
        <CapPart
          name="chatgpt.com"
          s={web === undefined ? 'wait' : web === 'active' ? 'ok' : 'warn'}
          tone={web === 'expired' ? 'warn' : undefined}
          word={web === 'expired' ? 'expired' : undefined}
          title={`chatgpt.com web session for this session's account${webError ? ` — could not sign in: ${webError}` : ''}`}
          testId="session-pill-chatgpt"
        >
          {web !== undefined && web !== 'active' && (
            <CapAction label="Sign in" onPress={() => { void useCodexWebStore.getState().signIn(webId).then((r) => showClosedSignIn(r, session.id, { accountId: webId })) }} testId="session-chatgpt-sign-in" />
          )}
        </CapPart>
      )}
      <CapPart
        name="Codex CLI"
        s={cli.s}
        tone={cli.tone}
        word={cli.word}
        title={signIn.place === 'machine' ? `Codex CLI sign-in on ${signIn.machine ?? 'its machine'}${signIn.kind === 'not-read' ? ' was not read' : signIn.kind === 'pending' ? ' is not read yet' : ', as its last read found it'}` : "Codex CLI sign-in for this session's account"}
        testId="session-pill-codexcli"
      >
        {(cliId || webId) && (
          <button
            type="button"
            onClick={() => { void doRefresh() }}
            disabled={checking}
            title="Refresh auth status"
            aria-label="Refresh auth status"
            className="cap-mini"
            data-testid="session-pill-refresh"
          >
            {REFRESH_GLYPH}
          </button>
        )}
      </CapPart>
    </Cap>
  )
}

/**
 * The GitHub group, on every tab but Ask Conductor's: the session's GitHub
 * connection by its dot, the repo slug on hover. Connected, the part shows and
 * hides the GitHub panel (pressed while it shows; Ctrl+/ still does it). A
 * repo that is found and not connected says "detected" and offers Configure.
 * With no repo found it is its ring, and a press opens the same Configure
 * dialog (the floating button over the terminal's corner did this before).
 */
function GitHubGroup({ session }: { session: Session }) {
  const gi = session.githubIntegration
  const slug = gi?.repoSlug
  const connected = !!gi?.enabled
  const visible = useGitHubStore((s) => s.panelVisible)
  const togglePanel = useGitHubStore((s) => s.togglePanel)
  const [setup, setSetup] = React.useState(false)
  const closeSetup = React.useCallback(() => setSetup(false), [])
  const part = connected
    ? (
      <CapPart
        name="GitHub"
        s="ok"
        title={slug ? `GitHub: ${slug} (connected)` : 'GitHub (connected)'}
        testId="session-pill-github"
        onPress={() => { togglePanel(); trackUsage('github.panel-toggled') }}
        pressed={visible}
      />
    )
    : slug
      ? (
        <CapPart name="GitHub" s="off" word="detected" title={`GitHub: ${slug} (detected — not connected)`} testId="session-pill-github">
          <CapAction label="Configure" onPress={() => setSetup(true)} testId="session-github-configure" />
        </CapPart>
      )
      : (
        <CapPart
          name="GitHub"
          s="off"
          title="Configure GitHub for this session"
          ariaLabel="Configure GitHub for this session"
          testId="session-pill-github"
          onPress={() => setSetup(true)}
          hasPopup="dialog"
        />
      )
  return (
    <>
      <Cap label="GitHub" testId="session-group-github">
        <CapLogo brand="github">{GITHUB_GLYPH}</CapLogo>
        {part}
      </Cap>
      {/* A fixed overlay, so the header's clip does not reach it; it hides
          with its tab, as it did in GitHubPanel. */}
      {setup && <GitHubSetupDialog sessionId={session.id} onClose={closeSetup} />}
    </>
  )
}

/**
 * The account and sign-in groups of the header. The account part names the
 * account this session runs as; the sign-in parts say whether it is signed in
 * (a green dot = good, a word only when it is not). Status comes from the
 * shared accountAuthStore, fetched on activate + after any sign-in/out +
 * manual refresh (never polled — the Claude Code check is heavy).
 */
function AccountGroups({ session }: { session: Session }) {
  const primary = useAccountProfilesStore((s) => s.profiles.find((p) => p.isPrimary))
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const refresh = useAccountAuthStore((s) => s.refresh)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountColourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  // P3.6 (row 7): chip colours from the identity when the account list names it.
  const accountsSnapshot = useProviderAccountsStore((s) => s.snapshot)
  const theme = useResolvedTheme()
  // How this tab names its account, as its assistant's package says: one of the
  // app's account profiles (Claude Code's), else one of the app's account list.
  const own = tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)
  const profiled = !!own?.accountProfiles
  // The claude.ai and Claude Code parts are Claude's own. Only LOCAL Claude
  // sessions carry per-session Claude Code creds + a claude.ai web session.
  // SSH (remote creds), Codex (not profile-scoped) and shell-only sessions show
  // none of them — same gate the context-menu auth items use.
  const claudeParts = (session.provider ?? 'claude') === 'claude'
  const applies = !session.shellOnly && session.sessionType === 'local' && profiled
  // The Ask help session (#465) keeps ONLY the account part: it still runs as an
  // account (that requirement predates this), but the claude.ai / Claude Code
  // parts and the GitHub group are workspace chrome a help surface does not
  // carry — and with no sign-in parts to feed, the status fetch is skipped too.
  const isAsk = session.kind === 'ask'
  const isSshProfiled = !session.shellOnly && session.sessionType === 'ssh' && profiled
  // A tab on an account of the app's list (Codex's), as the mockup v8 draws it:
  // its account and Watchdog, then its assistant's own group where it has one.
  const listedTab = !session.shellOnly && !isAsk && !!own && !profiled
  // SSH → local-profile mapping (harmonise-remote): an SSH session delivers its
  // signed-in account via /status (session.accountEmail; fallback the setup-
  // sentinel sshRemoteAccount). When that email matches a LOCAL account profile
  // on THIS machine, the claude.ai web session and the Claude Code sign-in are
  // local-machine actions on that identity, so the SSH header shows the SAME
  // groups as local, driven by that profile. No match → account only (there is
  // no local sign-in to show). session.accountEmail is sanitised at ingest, so
  // this is a plain equality against locally-configured profiles — no new trust.
  // sshMappedProfileId falls back to the session's launch profileId ONLY while
  // no remote email has arrived yet, so the parts resolve the moment a fresh
  // SSH session opens instead of only after a restart. Once the remote reports,
  // the email mapping alone decides (a known non-matching identity stays
  // account-only — never another account's affordances).
  const sshProfileId = isSshProfiled ? sshMappedProfileId(session, profiles) : undefined
  const sshProfile = useAccountProfilesStore((s) => (sshProfileId ? s.profiles.find((p) => p.id === sshProfileId) : undefined))
  // Account identity for the SSH part: the REPORTED remote email when known,
  // else the mapped launch profile's own email — so the account shows
  // immediately on connect and refines to the remote's reported email when
  // /status lands. `reportedEmail` tracks which of the two is being shown: a
  // locally-sourced stand-in must not be captioned as the remote's sign-in.
  const reportedEmail = isSshProfiled ? (session.accountEmail || session.sshRemoteAccount) : undefined
  const remoteEmail = isSshProfiled ? (reportedEmail || sshProfile?.accountEmail) : undefined
  // The profile whose auth status feeds the parts: the SSH-mapped local profile
  // for a mapped remote session, else this session's own (or the primary)
  // profile. Undefined for an SSH session with no local match (account-only).
  const profileId = isSshProfiled ? sshProfileId : (session.profileId ?? primary?.id)
  const profile = useAccountProfilesStore((s) => (profileId ? s.profiles.find((p) => p.id === profileId) : undefined))
  const status = useAccountAuthStore((s) => (profileId ? s.byProfile[profileId] : undefined))
  const claudeOffNow = useClaudeOff()
  // A tab through the session helper on its machine (the remote sessions
  // preview): its account comes from the field its start reads on that
  // machine (2.1.3-beta.19 section 3), or main says why
  // there is none.
  const throughHelper = useThroughHelper(session.id, isSshProfiled)
  // The account part opens the Switch account list where the session can
  // switch, by the status line's own rule (lane V1, L8's open point 2).
  const helperTab = useHelperTabHost(session)
  // The accounts the switch offers: the rule counts them where they are the
  // registry's, and the account's hover reads them for two of one name.
  const switchItems = useSwitchAccountItems(listedTab || profiles.length > 1 ? session : null, { profiles, aliases: accountAliases }, helperTab.host)
  const switchable = !isAsk && canSwitchAccountForSession({ provider: session.provider, isSsh: !!session.sshConfig, viaHelper: helperTab.viaHelper, shellOnly: !!session.shellOnly, profileCount: profiles.length, profiles, profileId: session.profileId, providerAccountCount: switchItems.length })
  // It hovers with the address the app knows for this session's account; with none, with the address of one of two accounts named alike.
  const address = useSessionAccountAddress(session, profiles)
  const switchTitle = address ? switchHover(address) : (addressWhereNamedAlike(switchItems, switchItems.find((i) => i.active)) || undefined)
  // A session that runs under a registry account (Codex) names it by the
  // footer's label rule, as its status line does (P3.6, row 20).
  const providerChip = useProviderAccountChip(listedTab ? session : null)
  const watchdog = useWatchdogPart(session)

  React.useEffect(() => {
    // This header renders only the ACTIVE session, so mounting/param-change is
    // "on activate". Fetch for a LOCAL Claude session, and for an SSH session
    // whose remote account maps to a local profile (profileId set). Re-fetch when
    // the session or its (possibly SSH-mapped) account changes -- and (WP2)
    // when Claude Code is switched off or back on: a not-checked answer is
    // never cached as an auth result, so switching back on asks again.
    if ((applies || isSshProfiled) && claudeParts && !isAsk && profileId) void refresh(profileId)
  }, [applies, isSshProfiled, claudeParts, isAsk, profileId, refresh, session.id, claudeOffNow])

  React.useEffect(() => {
    // Identity arrived → forget any recorded give-up for this session, so a
    // LATER loss of identity (e.g. a reconnect that starts from scratch) may
    // wait afresh instead of being pinned blank forever. No-op for non-SSH
    // sessions (both inputs undefined).
    if (remoteEmail || sshProfileId) sshAuthGiveUpMemory.clear(session.id)
  }, [remoteEmail, sshProfileId, session.id])

  // Phase 3 (harmonise-remote): an SSH Claude session. The ACCOUNT part is named
  // from its live /status accountEmail (fallback: the setup-sentinel snapshot
  // sshRemoteAccount). When that account maps to a LOCAL profile (sshProfileId,
  // above), the Claude group applies too — those checks are local-profile-scoped
  // and run on THIS machine for the account identity — so the header reads
  // exactly like a local one. With no local match, the account part stands
  // alone (the mockup v8's Unmapped state).
  if (isSshProfiled) {
    // A tab through the session helper names its account from the field its
    // start read on its machine (2.1.3-beta.19 section 3).
    // When that start named none, main says why and this part says so at once,
    // never a loading bar that waits for nothing (2.1.3-beta.18 release smoke).
    if (!remoteEmail && !sshProfileId && throughHelper && session.remoteAccountNotShown && REMOTE_ACCOUNT_NOT_SHOWN_TITLE[session.remoteAccountNotShown]) {
      return (
        <AiccGroup>
          <CapPart name={REMOTE_ACCOUNT_NOT_SHOWN_LABEL} s="off" title={REMOTE_ACCOUNT_NOT_SHOWN_TITLE[session.remoteAccountNotShown]} testId="session-pill-account-not-available" />
          {watchdog}
        </AiccGroup>
      )
    }
    // Neither a reported email nor a mapped profile yet: the loading state,
    // keyed by session.id so switching between two still-pending SSH sessions
    // remounts it with a FRESH give-up clock.
    if (!remoteEmail && !sshProfileId) return <SshAuthPending key={session.id} sessionId={session.id} watchdog={watchdog} />
    // Identity to show: the reported/mapped remote email when known, else the
    // mapped profile's own email or name as a first-connect placeholder, so the
    // header paints immediately instead of waiting on the first remote tick.
    const idEmail = remoteEmail || sshProfile?.accountEmail || ''
    const r = idEmail ? resolveAccountNameByEmail(idEmail, profiles, accountAliases) : ''
    const remoteName = idEmail
      ? (r === idEmail ? middleTruncateEmail(idEmail) : r)
      : (sshProfile?.name || 'Account')
    const remoteTone = resolveIdentityColor(
      chipColourKeyForEmail(idEmail, { profiles, snapshot: accountsSnapshot, overrides: accountColourOverrides }, session.accountColour ?? sshProfile?.colourKey),
      theme,
    )
    const accountTitle = reportedEmail
      ? `Remote Claude account: ${remoteEmail} (the account Claude Code's config names on the remote host)`
      : `Launch account: ${idEmail || remoteName} (the remote host has not reported its signed-in account yet)`
    const aicc = (
      <AiccGroup>
        <AccountPart name={remoteName} colour={remoteTone} title={accountTitle} sessionId={session.id} switchable={switchable} switchTitle={switchTitle} />
        {watchdog}
      </AiccGroup>
    )
    // Mapped to a local profile → the Claude group too, driven by that
    // profile's auth status. The account part keeps its remote name/tone/title.
    return sshProfileId && claudeParts
      ? <>{aicc}<ClaudeGroup session={session} status={status} profileId={sshProfileId} refresh={refresh} /></>
      : aicc
  }

  if (listedTab) {
    // 2.1.3-beta.42 (PARI42 PR 5, D38): a session on a machine's OWN sign-in (its record names no account of this computer's) is
    // named by the email its start read there, as the strip names it (machineOwnAccountName).
    const ownName = machineOwnAccountName(session, providerChip, (email) => nameByEmail(email, profiles, accountAliases))
    const account = providerChip
      ? <AccountPart name={providerChip.name} colour={resolveIdentityColor(providerChip.colourKey, theme)} title={providerChip.title} sessionId={session.id} switchable={switchable} switchTitle={switchTitle} />
      : ownName
        ? <AccountPart name={ownName} colour={resolveIdentityColor(chipColourKeyForEmail(session.accountEmail, { profiles, snapshot: accountsSnapshot, overrides: accountColourOverrides }, session.accountColour), theme)} title={`Account: ${session.accountEmail}`} sessionId={session.id} switchable={switchable} switchTitle={switchTitle} />
        : null
    return (
      <>
        {(account || watchdog) && <AiccGroup>{account}{watchdog}</AiccGroup>}
        {session.provider === 'codex' && <CodexGroup session={session} />}
      </>
    )
  }

  // Shell-only and other sessions: no account, no sign-ins (GitHub alone).
  if (!applies || !profileId) return null

  // Account part: the Claude account this session ACTUALLY runs as. The LIVE
  // captured identity (session.accountEmail — spawn-time capture from the
  // session's real config dir, refreshed on a mid-session /login) wins over
  // the profile's STORED label: the label is display metadata and can
  // disagree with what is really signed in inside that profile's dir (seen on
  // the WINDOWS_1 staging VM, whose fake-labelled profile carried real
  // credentials — the pill claimed the label while the session ran as the
  // real account). Owner requirement 2026-08-30: whatever account the launch
  // choice actually signed in as appears on top. The profile label remains
  // the fallback until the capture lands, so the part still paints instantly
  // and daily (label == reality) behaviour is unchanged.
  const email = session.accountEmail || profile?.accountEmail || ''
  // The profile's friendly name applies only while the part is showing THAT
  // profile's account — never relabel a diverged live account with it.
  const nameHint = profile?.accountEmail && profile.accountEmail === email ? profile?.name : undefined
  const accountName = email
    ? (() => {
        const r = resolveAccountName(email, nameHint, accountAliases)
        return r === email ? middleTruncateEmail(email) : r
      })()
    : (profile?.name || 'Account')
  const accountTone = resolveIdentityColor(
    chipColourKeyForEmail(email, { profiles, snapshot: accountsSnapshot, overrides: accountColourOverrides }, session.accountColour ?? profile?.colourKey),
    theme,
  )
  const accountTitle = email ? `Account: ${email}` : 'This session’s Claude account'
  const account = <AccountPart name={accountName} colour={accountTone} title={accountTitle} sessionId={session.id} switchable={switchable} switchTitle={switchTitle} />

  // Slim Ask header (#465): the account part alone.
  if (isAsk) return <AiccGroup>{account}</AiccGroup>

  // The full set, driven by this profile's auth status — the same set an
  // SSH-mapped session renders above (the account part differs only in its
  // label/tone/title).
  return (
    <>
      <AiccGroup>{account}{watchdog}</AiccGroup>
      {claudeParts && <ClaudeGroup session={session} status={status} profileId={profileId} refresh={refresh} />}
    </>
  )
}

/** The header's right side, in this order in every tab (2.1.3-beta.37,
 *  UXS1): the app's group and the harness group (AccountGroups), the
 *  connection group (SSH's, or Local on this computer), then GitHub. Ask
 *  Conductor's has the app's group alone. */
function HeaderGroups({ session }: { session: Session }) {
  const isAsk = session.kind === 'ask'
  return (
    <span className="head-groups" data-testid="session-header-groups">
      <AccountGroups session={session} />
      {session.sessionType === 'ssh'
        ? session.sshConfig && <SshGroup session={session} />
        : !isAsk && <LocalGroup session={session} />}
      {/* Never a GitHub group on the Ask session (#465) — structural, so even
          a stray githubIntegration on the record could not paint it. Keyed by
          the session: one header serves every tab, so a Configure dialog
          left open closes when the tab changes or closes, and can never save
          one session's GitHub settings into another's (the review round,
          MINOR 2; GitHubPanel cleared it on a session change before). Nor on a
          tab that cannot open here: it goes back as it was read. */}
      {!isAsk && unavailableAssistantOf(session) === undefined && <GitHubGroup key={session.id} session={session} />}
    </span>
  )
}

export default function SessionHeader({ session }: Props) {
  const theme = useResolvedTheme()
  const headerType = useRegionTypography('header')
  // Resolve identity per-theme (like every other migrated surface) so the accent
  // theme-shifts and a pre-migration reserved hue never leaks through.
  const identity = resolveIdentityColor(session.identityColorKey ?? bucketLegacyColorToKey(session.color), theme)
  // Orientation info folded in from the former standalone RepoBreadcrumb strip:
  // working directory (middle) + GitHub repo slug/connection (right). One bar
  // instead of two.
  const cwd = session.workingDirectory || ''
  // Ask Conductor wears a banded header instead of the ordinary name + cwd row:
  // it is the app answering, not one of your projects, and its working directory
  // (the staged help workspace) is an implementation detail nobody needs to read.
  const isAsk = session.kind === 'ask'
  // 2.1.3-beta.33 (lane V1; the approved "Notices and dialogs" mockup v1, its
  // re-attaching): while the tab is not live (re-attaching, restarting, or its
  // link off: stores/tabLinkStore.ts) its lamp here is a ring and the line in
  // its colour is held back, each fading up on attach; nothing is said.
  const ownLink = useTabLinkStore((s) => s.links[session.id])
  // A tab of another machine that main stands in one of its lists (waiting for its machine, taken, ended there, launch not made) is not
  // live either: its lamp and its line are held back as a link that is off holds them.
  const stands = useReachStore((s) => standingIn(s.view, session.id) !== null)
  const link = ownLink ?? (stands ? 'off' : undefined)
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <div
      data-ux-id={isAsk ? 'ask-band' : undefined}
      data-link={link}
      // One fixed height, one row (the approved mockup v8's .shead): the path
      // gives way first, then the name; the groups never wrap and never move
      // the terminal.
      className="flex items-center gap-3 px-4 h-[38px] border-b shrink-0 relative overflow-hidden"
      data-testid="session-header"
      style={{
        background: isAsk
          ? 'linear-gradient(180deg, color-mix(in srgb, var(--brand) 16%, var(--surface-panel)), var(--surface-panel))'
          : 'var(--surface-panel)',
        borderColor: isAsk ? 'color-mix(in srgb, var(--brand) 26%, var(--border-subtle))' : 'var(--border-subtle)',
        ...headerType,
      }}
    >
      {/* Session-color accent line that fades out toward the right --
          the gradient stops before fully transparent at ~70% so the
          colour reads strong on the left and dissolves toward the right. */}
      <div
        className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none"
        style={{ background: `linear-gradient(to right, ${identity} 0%, ${identity}80 15%, transparent 55%)`, ...headerLineStyle(link, reducedMotion) }}
        aria-hidden
        data-testid="session-header-line"
      />
      {isAsk ? <AskHeaderLead session={session} /> : (
        <>
          {/* Color dot: at-a-glance session identifier. Its lamp: a ring
              while the tab is not live, solid again on attach. */}
          <div
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={headerLampStyle(link, identity, reducedMotion)}
            role={link ? 'img' : undefined}
            aria-label={link ? linkSay(link) : undefined}
            title={link ? linkSay(link) : undefined}
            data-testid="session-header-lamp"
            data-link={link}
          />

          {/* The assistant's own mark before the name of its session (canvas
              F7), the same mark Accounts and the session type badges draw. */}
          {!session.shellOnly && <HeaderMark provider={session.provider} />}

          {/* Editable work name for this session (F2 / double-click tab / here). */}
          <SessionNameField session={session} />

          {/* Working directory — flexible middle, truncates first on narrow widths.
              (Passive orientation, no actions — formerly RepoBreadcrumb.) */}
          <span className="font-mono text-[11px] truncate min-w-0 flex-1" style={{ color: 'var(--text-muted)' }} title={cwd}>
            {cwd}
          </span>
        </>
      )}

      {/* The right side: the session's joined groups (lane V3; the approved
          mockup v8; their order 2.1.3-beta.37, UXS1): the app's (account,
          Watchdog), Claude's or Codex's sign-ins, the connection (SSH, or
          Local), then GitHub. */}
      <HeaderGroups session={session} />
      {/* The encrypted notes left this header for the command bar's Core band
          (ADR-018 D10): one lock with a count, the notes in its popover. */}
    </div>
  )
}
