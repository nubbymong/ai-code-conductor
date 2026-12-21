import React, { useCallback, useEffect, useMemo, useState } from 'react'
import type { DetachedRemote } from '../../../shared/types'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { listenForReach, useReachStore } from '../../stores/reachStore'
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useLaunchSessionAction } from '../../hooks/useLaunchConfig'
import { persistSessionState } from '../../session-persistence'
import { endRemoteAndReport } from '../../stores/sshEndNoticeStore'
import { describeDetachedAge, filterLiveEntries, pairDetachedEntry } from '../../utils/detachedRemotes'
import { describeDestination, effectiveRuntimeOf } from '../../../shared/detached-destination'
import { tmuxExactTarget } from '../../../shared/ssh-tmux-persistence'
import { RESUMABLE_WORD, cardStateOf, type CardState } from '../../utils/cardState'
import { MACHINE_STATE_WORDS } from '../../lib/linkRetry'
import { TOAST_WORDS } from '../../lib/tab-toast-words'
import { reachHover } from '../../../shared/machine-reach'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { resolveAccountNameByEmail } from '../../../shared/account-chip-color'
import { chipColourKeyForEmail } from '../../utils/accountChip'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { resolveRemoteResumableCollapsed } from './sessionsPanelState'
import { DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../ui/Dialog'
import { PagePortal } from '../ui/PagePortal'
import { ItemMenu, type MenuAt, type MenuEntry } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'

/**
 * Remote Resumable — the resume surface (SSH Persistent, Phase 3).
 *
 * Docked at the BOTTOM of the Running tab, under Active Sessions: the remotes
 * the user LEFT RUNNING, as a list of dim cards that survive an app restart.
 * One click reattaches; right-click removes.
 *
 * 2.1.3-beta.42 (lane REACH41, PR 5): THE CARD READS ONE THING, what main says
 * (stores/reachStore.ts, utils/cardState.ts). The window pings no host, probes
 * no session and keeps no timer of its own; a click verifies nothing first. A
 * card of a session its machine's helper keeps stands in one of five states
 * (one pill each): Resumable (the session was there at the last look, or no
 * look has answered yet), Checking (a try is open, or the quick tries run),
 * Unreachable, Needs Check (the app has stopped trying) and Ended (the machine
 * answered and does not hold the session). Ended STAYS until Remove: the card
 * is not pruned, and no later look brings it back. A card of a session kept
 * under tmux (an older file) has no state word and opens as it always did.
 *
 * THE PRESS, by state: Resumable opens the attach-only start (a tab that can
 * only attach, never launch); Checking, Unreachable and Needs Check ask main
 * to try the machine now (the press door, by the card's id) and open no tab;
 * Ended is the user's own start on the card's conversation (reconnect, the kept
 * mark, no attach-only), which says Conversation resumed as the same press on a
 * tab does. There is no dead-session dialog and no Start new: the card says it.
 */

/** The pill each state wears: its word (the card's own Resumable, else the word the app already says it in), its test id and its colour. */
const PILLS: Record<CardState, { word: string; testId: string; tone: 'success' | 'muted' | 'danger' | 'warning' }> = {
  resumable: { word: RESUMABLE_WORD, testId: 'rr-pill-resumable', tone: 'success' },
  checking: { word: MACHINE_STATE_WORDS.checking, testId: 'rr-pill-checking', tone: 'muted' },
  unreachable: { word: MACHINE_STATE_WORDS.unreachable, testId: 'rr-pill-unreachable', tone: 'danger' },
  'needs-check': { word: MACHINE_STATE_WORDS['needs-check'], testId: 'rr-pill-needs-check', tone: 'warning' },
  ended: { word: TOAST_WORDS.ended, testId: 'rr-pill-ended', tone: 'muted' },
}

const PILL_STYLE: Record<'success' | 'muted' | 'danger' | 'warning', React.CSSProperties> = {
  success: { background: 'color-mix(in srgb, var(--status-success) 16%, transparent)', color: 'var(--status-success)' },
  muted: { background: 'color-mix(in srgb, var(--text-muted) 16%, transparent)', color: 'var(--text-muted)' },
  danger: { background: 'color-mix(in srgb, var(--status-danger) 15%, transparent)', color: 'var(--status-danger)' },
  warning: { background: 'color-mix(in srgb, var(--status-warning) 16%, transparent)', color: 'var(--status-warning)' },
}

/**
 * What a press on a card with this state says to anyone who points at it (its hover and its aria-label). `how` is how far the last
 * try got, in the word the tab and the Machines page use (shared/machine-reach.ts REACH_WORDS), where the machine is in trouble and
 * a word is said; it is on the hover and in the accessible name, never on the pill.
 */
function pressWords(state: CardState | null, label: string, who: string, how?: string): { aria: string; title: string } {
  const said = how ? ` (${how})` : ''
  switch (state) {
    case 'checking': return { aria: `${label} — checking with the host${said}; press to check again`, title: `${label} — checking with ${who}${said}. Click to check again · right-click: Resume / Remove` }
    case 'unreachable': return { aria: `${label} — unreachable${said}; press to check again`, title: `${label} — ${who} did not answer${said}. Click to check again · right-click: Resume / Remove` }
    case 'needs-check': return { aria: `${label} — needs a check${said}; press to check again`, title: `${label} — the app has stopped trying ${who}${said}. Click to check again · right-click: Resume / Remove` }
    case 'ended': return { aria: `${label} — its session ended; carry on its conversation`, title: `${label} — its session ended on ${who}. Click to carry on its conversation in a new session · right-click: Resume / Remove` }
    default: return { aria: `Resume ${label} on ${who}`, title: `Click to resume on ${who} · right-click: Resume / Remove` }
  }
}

type CardModal =
  /** The saved config was deleted: nothing to launch, so Remove only. */
  | { kind: 'no-config'; entry: DetachedRemote }
  /** The saved config still exists but was EDITED to point elsewhere after the
   *  remote was left running (#54): resuming through it would land on the wrong
   *  destination, so Remove only — and say where the session really is. */
  | { kind: 'retargeted'; entry: DetachedRemote; config: TerminalConfig }

interface ContextMenuState {
  entry: DetachedRemote
  at: MenuAt
}

interface RemoteResumableSectionProps {
  /** Ids of the sessions that are CURRENTLY live. An entry whose id is already
   *  open must never be offered — resuming it would collide with a running
   *  tile (filterLiveEntries). */
  liveSessionIds: string[]
  /** Reveal a session that was just resumed or launched: select it, put the
   *  panel on Running, and switch the main view to sessions. */
  onRevealSession: (sessionId: string) => void
}

export default function RemoteResumableSection({ liveSessionIds, onRevealSession }: RemoteResumableSectionProps) {
  const theme = useResolvedTheme()
  const entries = useDetachedRemotesStore((s) => s.entries)
  const removeEntry = useDetachedRemotesStore((s) => s.remove)
  // What main says of the machines and of the cards (the one view); the window asks main nothing but that one read.
  const view = useReachStore((s) => s.view)
  const configs = useConfigStore((s) => s.configs)
  const collapsed = resolveRemoteResumableCollapsed(useSettingsStore((s) => s.settings.remoteResumableCollapsed))
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountColourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  // P3.6 (row 7): an entry's dot is its account's identity colour when the
  // account list names it (utils/accountChip), else the override as before.
  const accountsSnapshot = useProviderAccountsStore((s) => s.snapshot)
  // `reattach` reuses the detached remote's id and asks for reconnect (the resume).
  const reattach = useLaunchSessionAction()

  const [modal, setModal] = useState<CardModal | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)

  // Newest first: "left running 12m ago" reads better descending, and the
  // registry's own array order is append-on-detach (oldest first).
  const visible = useMemo(
    () => [...filterLiveEntries(entries, liveSessionIds)].sort((a, b) => b.detachedAt - a.detachedAt),
    [entries, liveSessionIds],
  )
  const hasEntries = visible.length > 0

  // Main's view is heard once for the app (the first terminal view sets it up too), and read once; the section may be on screen
  // before any terminal is. Nothing else is listened for: no focus handler, no ping, no timer (main looks at the machines).
  useEffect(() => { listenForReach() }, [])

  // ── Actions ───────────────────────────────────────────────────────────────

  /** Drop an entry from the persisted registry and flush, so the removal
   *  survives an immediate app close (the debounced autosave may not fire). */
  const dropEntry = useCallback((sessionId: string) => {
    removeEntry(sessionId)
    void persistSessionState()
  }, [removeEntry])

  /** Reattach: the ORIGINAL session id + reconnect, so the tmux target
   *  `ccc-<safeSid>` matches again and TerminalView spawns a reconnect. The
   *  registry entry is consumed by the resume — it is live now, not detached. */
  const resume = useCallback((entry: DetachedRemote, config: TerminalConfig) => {
    // 2.1.3-beta.19: a session the session helper keeps: the tab is marked, so
    // it attaches to it (or, with the switch off, says so and starts nothing).
    // 2.1.3-beta.42 (REACH41 PR 4): and the start can only attach.
    const id = reattach(config, { sessionId: entry.sessionId, reconnect: true, ...(entry.mux === 'helper' && entry.did ? { keptOn: entry.did } : {}) })
    if (!id) return
    dropEntry(entry.sessionId)
    onRevealSession(id)
  }, [reattach, dropEntry, onRevealSession])

  /**
   * Continue an Ended card: the user's own start. Its session is over on the machine, so the start may launch the program again, on the
   * conversation the card carries (main stamps it at the save; none recorded, none to carry on). Reconnect and the kept mark, as the
   * same press on a tab has them, so it says Conversation resumed there and nowhere else; NOT attach-only (there is nothing to attach).
   */
  const continueEnded = useCallback((entry: DetachedRemote, config: TerminalConfig) => {
    const carries = typeof entry.resumeUuid === 'string' && entry.resumeUuid !== '' && typeof entry.resumeCwd === 'string' && entry.resumeCwd !== ''
    const id = reattach(config, {
      sessionId: entry.sessionId,
      reconnect: true,
      ...(entry.did ? { keptOn: entry.did, mayLaunch: true as const } : {}),
      ...(carries ? { resume: { uuid: entry.resumeUuid as string, cwd: entry.resumeCwd as string } } : {}),
    })
    if (!id) return
    dropEntry(entry.sessionId)
    onRevealSession(id)
  }, [reattach, dropEntry, onRevealSession])

  /**
   * Remove: kill the remote first when it MIGHT still be live, then drop the
   * entry. A kill failure never blocks the drop — the user asked for the card
   * to go, and a host that cannot be reached now is exactly the case where
   * leaving the card forever is the worse outcome.
   *
   * The configId is what makes the kill actually land (Phase 3.5). Main has no
   * captured target for a DETACHED remote — `killPty` dropped it, and "Leave
   * running" is a killPty — so the bare-id call resolved 'no-target' and left
   * the remote tmux + claude alive. Naming the config lets main find the
   * machine that saved config reaches and end the session there through the
   * migration's ender. Prefer the id of the config this entry currently PAIRS
   * with (which follows a re-created config to its new id) over the one
   * recorded at detach time.
   *
   * 2.1.3-beta.40 (lane LEG39, PR 6): a session that was NOT ended ('failed',
   * or 'no-target': the machine is not added, or the config no longer reaches
   * it) is said, with the command that ends it by hand (sshEndNoticeStore); the
   * card goes either way.
   */
  const removeRemote = useCallback(async (entry: DetachedRemote, mightBeLive: boolean) => {
    const pairing = pairDetachedEntry(entry, configs)
    // A RETARGETED entry is never ended through its config (#54): that config
    // now dials a different host, main refuses the target anyway, and the real
    // remote would be left running with the user told nothing. The dialog says
    // where it is and how to end it there; Remove only forgets the card.
    // 2.1.3-beta.19: one the session helper keeps is ended through it, on the
    // machine its entry names (no config needed: the helper finds it by id).
    if (mightBeLive && entry.mux === 'helper') {
      try { void Promise.resolve(window.electronAPI?.machines?.remote?.endTab?.(entry.sessionId, entry.did)).catch(() => {}) } catch { /* the card still goes */ }
    } else if (mightBeLive && pairing.kind !== 'retargeted') {
      const configId = pairing.kind === 'paired' ? pairing.config.id : entry.configId
      // Not awaited: main reads the target as the call arrives, and the result
      // only surfaces when it needs the user (the End notice). Best-effort: the
      // remote is at worst still detached, and the card goes.
      endRemoteAndReport(entry.sessionId, { sessionId: entry.sessionId, configId }, { host: entry.host, username: entry.username })
    }
    dropEntry(entry.sessionId)
  }, [dropEntry, configs])

  /** The whole-card action, by what main says of the card (nothing is verified first). */
  const activateCard = useCallback((entry: DetachedRemote) => {
    const pairing = pairDetachedEntry(entry, configs)
    if (pairing.kind === 'deleted') {
      // The saved config was deleted. Nothing to launch and nothing to reattach
      // into — say so and offer Remove.
      setModal({ kind: 'no-config', entry })
      return
    }
    if (pairing.kind === 'retargeted') {
      // The config exists but was edited to point elsewhere (#54). Resuming
      // through it would land on the wrong machine — say so and offer Remove.
      setModal({ kind: 'retargeted', entry, config: pairing.config })
      return
    }
    const config = pairing.config
    const state = cardStateOf(entry, useReachStore.getState().view)
    if (state === 'ended') { continueEnded(entry, config); return }
    if (state === 'checking' || state === 'unreachable' || state === 'needs-check') {
      // Main tries the machine now (the press door takes the card's id; it only looks and attaches). No tab opens: the card says what
      // comes of it. A card main did not read (gone) opens the way a Resumable one does; one it finds ended is continued.
      void Promise.resolve(window.electronAPI?.pty?.reconnectHeld?.(entry.sessionId)).then((answer) => {
        if (answer === 'gone') resume(entry, config)
        else if (answer === 'ended') continueEnded(entry, config)
      }, () => { /* main did not answer: the card stays, and a press tries again */ })
      return
    }
    resume(entry, config)
  }, [configs, resume, continueEnded])

  // Nothing left running: no header, no empty state. The section is evidence of
  // a thing that happened, and an empty one is noise on every other launch.
  //
  // The DIALOGS are rendered outside this (below): a Remove from a dialog drops
  // the entry, which can empty the section, and nesting the dialog inside would
  // unmount it at the instant the card vanished.
  const section = !hasEntries ? null : (
    <div
      className="shrink-0 mt-auto px-2 pb-2"
      style={{ borderTop: '1px solid var(--border-subtle)' }}
      data-testid="remote-resumable"
    >
      <button
        onClick={() => void updateSettings({ remoteResumableCollapsed: !collapsed })}
        aria-expanded={!collapsed}
        className="w-full px-1 pt-2 pb-1 flex items-center gap-1.5 focus-ring rounded"
        title={collapsed ? 'Expand Remote Resumable' : 'Collapse Remote Resumable'}
        data-testid="remote-resumable-header"
      >
        <svg
          width="9" height="9" viewBox="0 0 10 10" fill="currentColor"
          className="transition-transform"
          style={{ color: 'var(--text-muted)', transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
          aria-hidden
        >
          <polygon points="2,2 8,5 2,8" />
        </svg>
        <span className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
          Remote Resumable
        </span>
        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }} data-testid="remote-resumable-count">
          {visible.length}
        </span>
      </button>

      {!collapsed && visible.map((entry) => {
        const pairing = pairDetachedEntry(entry, configs)
        const config = pairing.kind === 'paired' ? pairing.config : undefined
        const retargeted = pairing.kind === 'retargeted'
        // Null for a card of a session kept under tmux: no state word, and it opens as it always did.
        const state = cardStateOf(entry, view)
        const pill = state ? PILLS[state] : null
        const gone = state === 'unreachable'
        const checking = state === 'checking'
        const identity = config
          ? resolveIdentityColor(config.identityColorKey ?? bucketLegacyColorToKey(config.color), theme)
          : 'var(--text-muted)'
        const accountDot = entry.accountEmail
          ? resolveIdentityColor(chipColourKeyForEmail(entry.accountEmail, { profiles, snapshot: accountsSnapshot, overrides: accountColourOverrides }, undefined), theme)
          : null
        const accountName = entry.accountEmail
          ? resolveAccountNameByEmail(entry.accountEmail, profiles, accountAliases)
          : null
        const hostLine = `${entry.username}@${entry.host} · left ${describeDetachedAge(entry.detachedAt, Date.now())}`
        const label = entry.label || entry.sessionId
        // How far the machine's last try got, and the address hint where main says so, where the card's state is the machine's (not Resumable,
        // not Ended): machine-reach.ts reachHover says it, or nothing.
        const reached = state && state !== 'resumable' && state !== 'ended' ? view.machines.find((m) => m.did === entry.did) : undefined
        const words = pressWords(state, label, `${entry.username}@${entry.host}`, reached ? reachHover(reached.how, reached.changed !== undefined) : undefined)

        return (
          <button
            key={entry.sessionId}
            type="button"
            onClick={() => activateCard(entry)}
            onContextMenu={(e) => { e.preventDefault(); setContextMenu({ entry, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } }) }}
            aria-label={
              config
                ? words.aria
                : retargeted
                  ? `${label} — saved config now points elsewhere; open options`
                  : `${label} — saved config deleted; open options`
            }
            title={
              config
                ? words.title
                : retargeted
                  ? `${label} — its saved config was edited to point at a different destination. Click for details; right-click to remove.`
                  : `${label} — its saved config was deleted. Right-click to remove.`
            }
            className="rr-card relative w-full my-0.5 px-2.5 py-[7px] rounded-[9px] overflow-hidden text-left focus-ring"
            style={{
              // The card's base fill, read back by `.rr-card:hover` so the lift
              // works from whichever base this card has. A gone one is tinted
              // 5% danger — faint enough to read as a mood, not an alert.
              '--rr-card-bg': gone
                ? 'color-mix(in srgb, var(--status-danger) 5%, var(--surface-base))'
                : 'var(--surface-base)',
              // Identity reads as a DIM inset bar (30% mix), not a border: the
              // whole section sits at a lower weight than the live cards above
              // it, so a full-strength identity edge would out-shout them.
              boxShadow: `inset 3px 0 0 color-mix(in srgb, ${identity} 30%, transparent)`,
            } as React.CSSProperties}
            data-testid="remote-resumable-card"
            data-session-id={entry.sessionId}
            {...(state ? { 'data-state': state } : {})}
            data-pairing={pairing.kind}
          >
            <span className="flex items-center gap-2">
              <span
                className="text-[13px] font-semibold flex-1 min-w-0 truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                {label}
              </span>
              {pill && (
                <span
                  className="inline-flex items-center gap-[5px] text-[8.5px] font-bold leading-none px-[7px] py-[3px] rounded-full shrink-0"
                  style={PILL_STYLE[pill.tone]}
                  data-testid={pill.testId}
                >
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'currentColor' }} aria-hidden />
                  {pill.word}
                </span>
              )}
            </span>
            <span className="mt-1 flex items-center gap-1.5 min-w-0">
              {accountDot && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: accountDot }}
                  role="img"
                  aria-label={accountName ? `Account: ${accountName}` : 'Account'}
                  title={entry.accountEmail}
                  data-testid="rr-account-dot"
                />
              )}
              <span
                className="font-mono text-[10px] min-w-0 truncate"
                style={{ color: 'var(--text-muted)' }}
                title={hostLine}
              >
                {hostLine}
              </span>
              {checking && (
                <span
                  className="rr-host-check w-[5px] h-[5px] rounded-full shrink-0"
                  style={{ background: 'var(--text-muted)' }}
                  role="img"
                  aria-label="Checking with the host"
                  title="Checking with the host..."
                  data-testid="rr-host-checking"
                />
              )}
            </span>
          </button>
        )
      })}

      {/* On the page itself (the one menu part draws itself there): this
          list is inside a size container (styles.css .views). */}
      {contextMenu && (
        <ItemMenu
          label="Remote session"
          items={remoteResumableMenu({
            config: pairDetachedEntry(contextMenu.entry, configs).kind,
            ended: cardStateOf(contextMenu.entry, view) === 'ended',
            onResume: () => { activateCard(contextMenu.entry) },
            onRemove: () => {
              // Every card may still have a holder there, an Ended one too (a holder with nothing launched in it, or with an away clock,
              // is listed and cannot be attached to): Remove ends it through its machine, and an End of a session that is gone ends nothing.
              void removeRemote(contextMenu.entry, true)
            },
          })}
          at={contextMenu.at}
          onClose={() => setContextMenu(null)}
          testId="rr-context-menu"
        />
      )}
    </div>
  )

  return (
    <>
      {section}

      {/* The dialogs are `fixed` and this list is inside a size container
          (styles.css .views): drawn on the page itself. */}
      <PagePortal>
      {modal?.kind === 'no-config' && (
        <MissingConfigDialog
          label={modal.entry.label || modal.entry.sessionId}
          host={`${modal.entry.username}@${modal.entry.host}`}
          onRemove={() => {
            const e = modal.entry
            setModal(null)
            void removeRemote(e, true)
          }}
          onCancel={() => setModal(null)}
        />
      )}

      {modal?.kind === 'retargeted' && (
        <RetargetedConfigDialog
          label={modal.entry.label || modal.entry.sessionId}
          was={describeDestination(modal.entry)}
          now={describeConfigDestination(modal.config)}
          tmuxTarget={tmuxExactTarget(modal.entry.sessionId)}
          onRemove={() => {
            const e = modal.entry
            setModal(null)
            // Forget only (see removeRemote): the remote is on a host this
            // config no longer reaches.
            void removeRemote(e, false)
          }}
          onCancel={() => setModal(null)}
        />
      )}
      </PagePortal>
    </>
  )
}

/** Where a saved config points NOW, in the same words the entry uses for where
 *  the session was left, so the retargeted dialog reads as one before/after. */
function describeConfigDestination(config: TerminalConfig): string {
  const ssh = config.sessionType === 'ssh' ? config.sshConfig : undefined
  if (!ssh) return 'a local session'
  return describeDestination({ host: ssh.host, username: ssh.username, port: ssh.port, runtime: effectiveRuntimeOf(ssh) })
}

/* ── context menu ─────────────────────────────────────────────────────────── */

/** 8 A resumable remote's (2.1.3-beta.38 lane MENU38: the one menu part):
 *  Resume, refused while its saved config is gone or now points elsewhere
 *  (2.1.3-beta.42: on a card that reads Ended it carries on its conversation in a new session);
 *  Remove, which ends the remote session and forgets it. */
export const remoteResumableMenu = (v: { config: 'paired' | 'deleted' | 'retargeted'; ended?: boolean; onResume: () => void; onRemove: () => void }): MenuEntry[] => [
  {
    id: 'resume', label: 'Resume', run: v.onResume, testId: 'rr-ctx-resume',
    why: v.config === 'paired' ? null : v.config === 'retargeted' ? 'Config changed' : 'Config deleted',
    hover: v.config === 'paired' ? (v.ended === true ? 'Carry on its conversation in a new session' : 'Reattach to the remote session')
      : v.config === 'retargeted' ? 'The saved config for this remote now points at a different destination' : 'The saved config for this remote was deleted',
  },
  { id: 'remove', label: MENU_WORDS.remove, red: true, hover: 'Ends the remote session and forgets it', run: v.onRemove, testId: 'rr-ctx-remove' },
]

/* ── dialogs ──────────────────────────────────────────────────────────────── */

const DEAD_GLYPH = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9" /><path d="M12 7v6" /><path d="M12 16.5v.01" />
  </svg>
)

/** The saved config was deleted while the remote was left running. There is no
 *  template to relaunch, so the only offer is to forget it (killing the remote
 *  first if it might still be up). */
function MissingConfigDialog({ label, host, onRemove, onCancel }: {
  label: string
  host: string
  onRemove: () => void
  onCancel: () => void
}) {
  useDialogEscape(onCancel)
  return (
    <DialogOverlay testId="rr-missing-config-dialog">
      <DialogPanel labelledBy="rr-missing-title" testId="rr-missing-config-panel" role="alertdialog">
        <DialogHeader
          title={`${label} — its saved config was deleted.`}
          titleId="rr-missing-title"
          subtitle={`There is no template left to resume ${host} with. Removing it ends the remote session and forgets the card.`}
          glyph={DEAD_GLYPH}
          glyphAccent="var(--status-warning)"
          onClose={onCancel}
          closeTestId="rr-missing-close"
        />
        <DialogFooter>
          <DialogButton onClick={onCancel} testId="rr-missing-cancel">Cancel</DialogButton>
          <DialogButton variant="danger" onClick={onRemove} testId="rr-missing-remove">Remove</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}

/** The saved config still exists but was EDITED to point somewhere else after
 *  the remote was left running (#54). Resuming through it would land on the
 *  wrong destination and End through it would kill the wrong host's session
 *  (main refuses that target too), so the only offer is to forget the card —
 *  and to say where the session really is, so the user can end it there. */
function RetargetedConfigDialog({ label, was, now, tmuxTarget, onRemove, onCancel }: {
  label: string
  was: string
  now: string
  tmuxTarget: string
  onRemove: () => void
  onCancel: () => void
}) {
  useDialogEscape(onCancel)
  return (
    <DialogOverlay testId="rr-retargeted-dialog">
      <DialogPanel labelledBy="rr-retargeted-title" testId="rr-retargeted-panel" role="alertdialog">
        <DialogHeader
          title={`${label} — its saved config now points elsewhere.`}
          titleId="rr-retargeted-title"
          subtitle={`It was left running on ${was}; the config has since been edited to ${now}. Resuming through it would land on the wrong destination, so this card can only be removed. Removing forgets the card here; the remote session keeps running on ${was} until you end it there (tmux kill-session -t ${tmuxTarget}).`}
          glyph={DEAD_GLYPH}
          glyphAccent="var(--status-warning)"
          onClose={onCancel}
          closeTestId="rr-retargeted-close"
        />
        <DialogFooter>
          <DialogButton onClick={onCancel} testId="rr-retargeted-cancel">Cancel</DialogButton>
          <DialogButton variant="danger" onClick={onRemove} testId="rr-retargeted-remove">Remove</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
