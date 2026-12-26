import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { DetachedRemote } from '../../../shared/types'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { listenForReach, useReachStore } from '../../stores/reachStore'
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useLaunchSessionAction } from '../../hooks/useLaunchConfig'
import { persistSessionState } from '../../session-persistence'
import { endRemoteAndReport } from '../../stores/sshEndNoticeStore'
import { configForDetachedEntry, filterLiveEntries, pairDetachedEntry } from '../../utils/detachedRemotes'
import { describeDestination, effectiveRuntimeOf } from '../../../shared/detached-destination'
import { tmuxExactTarget } from '../../../shared/ssh-tmux-persistence'
import { cardStateOf, type CardState } from '../../utils/cardState'
import { MACHINE_STATE_WORDS } from '../../lib/linkRetry'
import { TOAST_WORDS } from '../../lib/tab-toast-words'
import { LEFT_RUNNING_WORDS, isIpAddressText, reachHover } from '../../../shared/machine-reach'
import { machineShownName } from '../../../shared/container-rows'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { resolveRemoteResumableCollapsed } from './sessionsPanelState'
import { GroupTwisty } from './GroupHead'
import { ListEdges } from './ListEdges'
import { HarnessPill, harnessName, rgbChannels } from './Badges'
import { DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../ui/Dialog'
import { PagePortal } from '../ui/PagePortal'
import { ItemMenu, type MenuAt, type MenuEntry } from '../ui/ItemMenu'
import { MENU_WORDS } from '../ui/menuWords'
import { unavailableAssistantMessage, unavailableAssistantOf } from '../../../shared/providers/ids'

/**
 * Left running: the sessions the user left running on a machine, as a list of session cards at the foot of the Running tab (SSH
 * Persistent, Phase 3; named Left running, and drawn, as the owner-approved "Machine setup and Left running" v1, 2.1.3-beta.42, lane
 * REACH41, PR 7). The cards survive an app restart. One press brings the session back, or does what its state says.
 *
 * THE CARD READS ONE THING, what main says (stores/reachStore.ts, utils/cardState.ts, PR 5). The window pings no host, probes no
 * session and keeps no timer of its own for a machine; a click verifies nothing first. A card of a session its machine's helper keeps
 * stands in one of five states, said once, as one status (a dot and a word): Ready (the session was there at the last look, or no look
 * has answered yet), Checking (a try is open, or the quick tries run), Unreachable (the last try got no answer; the second row says
 * when the next one is), Needs Check (the app has stopped trying) and Ended (the machine answered and does not hold the session).
 * Ended STAYS until Remove: the card is not pruned, and no later look brings it back. A card of a session kept under tmux (an older
 * file) has no state word and opens as it always did.
 *
 * A card has two rows: its name and its status; then the machine (named as the Machines page names it: never a user name, never an
 * address) with the next try, and the harness. What a press does is the cap in the second row where it does something of its own
 * (Open on Ready, Continue on Ended): Checking, Unreachable and Needs Check have none, and a press on those two tries the machine now.
 *
 * THE PRESS, by state: Ready opens the attach-only start (a tab that can only attach, never launch); Checking does nothing (a try is
 * open already); Unreachable and Needs Check ask main to try the machine now (the press door, by the card's id) and open no tab; Ended
 * is the user's own start on the card's conversation (reconnect, the kept mark, no attach-only), which says Conversation resumed as the
 * same press on a tab does. There is no dead-session dialog and no Start new: the card says it. THE MENU (right-click or Shift+F10)
 * has the card's own press first, then Remove, which ends the session on its machine where it may still run and forgets the card.
 *
 * The order is by when each was left, newest first, and a state never moves a card. The setting that folds the group is still
 * remoteResumableCollapsed (it is the user's, and keeps its value).
 */

/** What each state says, and the tone it is drawn in (Checking and Ended are neutral: they are no one's trouble yet). */
const STATE: Record<CardState, { word: string; tone: 'success' | 'neutral' | 'danger' | 'warning' }> = {
  ready: { word: LEFT_RUNNING_WORDS.ready, tone: 'success' },
  checking: { word: MACHINE_STATE_WORDS.checking, tone: 'neutral' },
  unreachable: { word: MACHINE_STATE_WORDS.unreachable, tone: 'danger' },
  'needs-check': { word: MACHINE_STATE_WORDS['needs-check'], tone: 'warning' },
  ended: { word: TOAST_WORDS.ended, tone: 'neutral' },
}

/** What a press on a card does, where it does something: its word is the cap and the menu's first item. */
type Press = 'open' | 'continue' | 'try'
const PRESS_WORD: Record<Press, string> = { open: LEFT_RUNNING_WORDS.open, continue: LEFT_RUNNING_WORDS.continue, try: LEFT_RUNNING_WORDS.tryNow }

/** A card with no state (kept under tmux) opens as it always did; Checking has no press. */
function pressOf(state: CardState | null): Press | null {
  switch (state) {
    case null:
    case 'ready': return 'open'
    case 'ended': return 'continue'
    case 'unreachable':
    case 'needs-check': return 'try'
    default: return null
  }
}

const MINUTE_MS = 60_000

/** "Next try N min": whole minutes, rounded up, from the time main gives; nothing when none is given or it has passed. */
function nextTryLine(nextAt: number | undefined, now: number): string | undefined {
  if (nextAt === undefined) return undefined
  const left = nextAt - now
  return left > 0 ? LEFT_RUNNING_WORDS.nextTry(Math.ceil(left / MINUTE_MS)) : undefined
}

const windowShown = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden'

/**
 * A clock that tries nothing: it redraws the section once a minute, so "Next try N min" counts down, and only while `active` (an
 * Unreachable card with a time to say is on screen) and the window is shown. It reads no machine and asks main nothing; when the window
 * is shown again it redraws at once.
 */
function useMinuteClock(active: boolean): void {
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [shown, setShown] = useState(windowShown)
  useEffect(() => {
    const on = (): void => { const now = windowShown(); setShown(now); if (now) redraw() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  useEffect(() => {
    if (!active || !shown) return
    const id = setInterval(redraw, MINUTE_MS)
    return () => clearInterval(id)
  }, [active, shown])
}

/** The machine's name on a card: as the Machines page names it, never a user name and never an address. A card of a machine's helper (it has
 *  a device id) says that name or nothing: until the page's list is read, or when the machine is no longer on it, the ssh host the card was left
 *  on is not the page's name for it, and it would change under the user's eyes. Only a card with no device id (a session kept under tmux, which
 *  no machine of the page holds) has the host to say, unless it is an address. */
function machineNameOf(entry: Pick<DetachedRemote, 'did' | 'host'>, machines: ReadonlyArray<Parameters<typeof machineShownName>[0] & { did: string }>): string | null {
  if (entry.did) {
    const m = machines.find((x) => x.did === entry.did)
    const shown = m ? machineShownName(m) : ''
    return shown !== '' ? shown : null
  }
  const host = typeof entry.host === 'string' ? entry.host.trim() : ''
  return host !== '' && !isIpAddressText(host) ? host : null
}

type CardModal =
  /** The saved config was deleted: nothing to launch, so Remove only. */
  | { kind: 'no-config'; entry: DetachedRemote }
  /** The saved config still exists but was EDITED to point elsewhere after the
   *  remote was left running (#54): resuming through it would land on the wrong
   *  destination, so Remove only, which says what it does to the session. */
  | { kind: 'retargeted'; entry: DetachedRemote; config: TerminalConfig }

interface ContextMenuState {
  entry: DetachedRemote
  at: MenuAt
}

interface LeftRunningSectionProps {
  /** Ids of the sessions that are CURRENTLY live. An entry whose id is already
   *  open must never be offered — resuming it would collide with a running
   *  tile (filterLiveEntries). */
  liveSessionIds: string[]
  /** Reveal a session that was just resumed or launched: select it, put the
   *  panel on Running, and switch the main view to sessions. */
  onRevealSession: (sessionId: string) => void
}

export default function LeftRunningSection({ liveSessionIds, onRevealSession }: LeftRunningSectionProps) {
  const theme = useResolvedTheme()
  const entries = useDetachedRemotesStore((s) => s.entries)
  const removeEntry = useDetachedRemotesStore((s) => s.remove)
  // What main says of the machines and of the cards (the one view); the window asks main nothing but that one read.
  const view = useReachStore((s) => s.view)
  const configs = useConfigStore((s) => s.configs)
  const collapsed = resolveRemoteResumableCollapsed(useSettingsStore((s) => s.settings.remoteResumableCollapsed))
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  // The machines as the Machines page lists them: a card names its machine as that page does.
  const machines = useHostAccountsStore((s) => s.machines)
  const machinesLoaded = useHostAccountsStore((s) => s.loaded)
  // `reattach` reuses the detached remote's id and asks for reconnect (the resume).
  const reattach = useLaunchSessionAction()

  const [modal, setModal] = useState<CardModal | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  // The cards draw no bar: their edges say there is more (ListEdges).
  const cardsRef = useRef<HTMLDivElement>(null)

  // Newest first, by when each was left (the registry's own array order is append-on-detach, oldest first). A state never moves a card.
  const visible = useMemo(
    () => [...filterLiveEntries(entries, liveSessionIds)].sort((a, b) => b.detachedAt - a.detachedAt),
    [entries, liveSessionIds],
  )
  const hasEntries = visible.length > 0

  // Main's view is heard once for the app (the first terminal view sets it up too), and read once; the section may be on screen
  // before any terminal is. Nothing else is listened for: no focus handler, no ping, no timer (main looks at the machines).
  useEffect(() => { listenForReach() }, [])
  // The machines' names are read once for the app (the Machines page's own list); a card of a machine's helper needs them to name it.
  const hasHelperCard = visible.some((e) => e.mux === 'helper' && typeof e.did === 'string')
  useEffect(() => {
    if (hasHelperCard && !machinesLoaded) void Promise.resolve(useHostAccountsStore.getState().load()).catch(() => undefined)
  }, [hasHelperCard, machinesLoaded])
  // The next try is counted down by a clock that tries nothing: only while an Unreachable card with a time to say is on screen.
  const clockOn = !collapsed && visible.some((e) => {
    const m = view.machines.find((x) => x.did === e.did)
    return cardStateOf(e, view) === 'unreachable' && m?.nextAt !== undefined
  })
  useMinuteClock(clockOn)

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
    const id = reattach(config, { sessionId: entry.sessionId, reconnect: true, fullAccessGiven: entry.fullAccessGiven, ...(entry.mux === 'helper' && entry.did ? { keptOn: entry.did } : {}) })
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
      fullAccessGiven: entry.fullAccessGiven,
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
    // remote would be left running with the user told nothing. For one kept
    // under tmux the dialog says where it is and how to end it there, and
    // Remove only forgets the card.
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
    // Its assistant is one this version does not have: a press opens and tries nothing; the card's hover says so.
    if (unavailableAssistantOf(config) !== undefined) return
    const state = cardStateOf(entry, useReachStore.getState().view)
    if (state === 'ended') { continueEnded(entry, config); return }
    // Checking: a try is open already, so a press asks for nothing and opens nothing.
    if (state === 'checking') return
    if (state === 'unreachable' || state === 'needs-check') {
      // Main tries the machine now (the press door takes the card's id; it only looks and attaches). No tab opens: the card says what
      // comes of it. A card main did not read (gone) opens the way a Ready one does. One main finds ended is not continued by this press,
      // which was a try: main's view says Ended next, and Continue is the user's own press then (the mockup: Checking, then its state).
      void Promise.resolve(window.electronAPI?.pty?.reconnectHeld?.(entry.sessionId)).then((answer) => {
        if (answer === 'gone') resume(entry, config)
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
  const now = Date.now()
  const section = !hasEntries ? null : (
    <div className="lr-group" data-testid="left-running">
      <div className="grp-head lr-head">
        <button
          type="button"
          onClick={() => void updateSettings({ remoteResumableCollapsed: !collapsed })}
          aria-expanded={!collapsed}
          className="lr-fold focus-ring"
          title={`${collapsed ? 'Expand' : 'Collapse'} ${LEFT_RUNNING_WORDS.group}`}
          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${LEFT_RUNNING_WORDS.group}`}
          data-testid="left-running-header"
        >
          <span className="grp-tw" aria-hidden><GroupTwisty /></span>
          <span className="grp-name">{LEFT_RUNNING_WORDS.group}</span>
          <span className="lr-count" data-testid="left-running-count">{visible.length}</span>
        </button>
      </div>

      {!collapsed && (
        <div className="ledges">
        <div ref={cardsRef} className="lr-cards" data-testid="left-running-cards">
          {visible.map((entry) => {
            const pairing = pairDetachedEntry(entry, configs)
            const config = pairing.kind === 'paired' ? pairing.config : undefined
            const retargeted = pairing.kind === 'retargeted'
            // Null for a card of a session kept under tmux: no state word, and it opens as it always did.
            const state = cardStateOf(entry, view)
            const shown = state ? STATE[state] : null
            const label = entry.label || entry.sessionId
            const machine = machineNameOf(entry, machines)
            // The machine's own trouble (how far its last try got, the address hint, and when the next try is) is the machine's: a card
            // whose state is the machine's (not Ready, not Ended) says it.
            const reached = state && state !== 'ready' && state !== 'ended' ? view.machines.find((m) => m.did === entry.did) : undefined
            const next = state === 'unreachable' ? nextTryLine(reached?.nextAt, now) : undefined
            const how = reached ? reachHover(reached.how, reached.changed !== undefined) : undefined
            // A card whose saved config is gone or points elsewhere asks about Remove when pressed: it has no cap and its words say so.
            const missing = unavailableAssistantOf(config)
            const press = config && missing === undefined ? pressOf(state) : null
            const pressWord = press ? PRESS_WORD[press] : undefined
            // The cap says what a press does where it does something of its own: Open, Continue. Where a press tries the machine again
            // (Unreachable, Needs Check) the line says when the next try is, and the hover says Try now.
            const cap = press === 'open' || press === 'continue' ? pressWord : undefined
            const identity = config ? resolveIdentityColor(config.identityColorKey ?? bucketLegacyColorToKey(config.color), theme) : ''
            const aria = [label, machine, shown?.word, next ?? cap, how].filter((p): p is string => typeof p === 'string' && p !== '').join(', ')
            const title = [pressWord, how].filter((p): p is string => typeof p === 'string' && p !== '').join(' \u00b7 ')

            return (
              <button
                key={entry.sessionId}
                type="button"
                onClick={() => activateCard(entry)}
                onContextMenu={(e) => { e.preventDefault(); setContextMenu({ entry, at: { x: e.clientX, y: e.clientY, from: e.currentTarget } }) }}
                onKeyDown={(e) => {
                  // Shift+F10 and the Menu key open the menu, as the right button does, from the card.
                  if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
                    e.preventDefault()
                    const r = e.currentTarget.getBoundingClientRect()
                    setContextMenu({ entry, at: { x: r.left + 12, y: r.bottom - 6, from: e.currentTarget } })
                  }
                }}
                aria-label={
                  config
                    ? aria
                    : retargeted
                      ? `${label} — saved config now points elsewhere; open options`
                      : `${label} — saved config deleted; open options`
                }
                title={
                  config
                    ? (missing !== undefined ? unavailableAssistantMessage(missing) : title !== '' ? title : undefined)
                    : retargeted
                      ? `${label} — its saved config was edited to point at a different destination. Click for details; right-click to remove.`
                      : `${label} — its saved config was deleted. Right-click to remove.`
                }
                className="session-card lr-card w-full text-left focus-ring"
                style={{ '--sc': rgbChannels(identity) } as React.CSSProperties}
                data-testid="left-running-card"
                data-session-id={entry.sessionId}
                {...(state ? { 'data-state': state } : {})}
                data-pairing={pairing.kind}
              >
                <span className="cd-rows">
                  <span className="cd-top">
                    <span className="cd-nm">
                      <span className="cd-name" title={label}>{label}</span>
                    </span>
                    {shown && state && (
                      <span className="lr-st" data-testid="left-running-state" data-lr={state} data-tone={shown.tone}>
                        <span
                          className={state === 'checking' ? 'lr-dot rr-host-check' : 'lr-dot'}
                          aria-hidden
                          {...(state === 'ended' ? { 'data-hollow': '' } : {})}
                          data-testid="left-running-dot"
                        />
                        <span>{shown.word}</span>
                      </span>
                    )}
                  </span>
                  <span className="cd-mach meta">
                    {machine && <span className="cd-mach-n" title={machine} data-testid="left-running-machine">{machine}</span>}
                    {next && <span className="lr-next" data-testid="left-running-next">{next}</span>}
                  </span>
                  <span className="cd-model">
                    {cap && <span className="lr-act" aria-hidden data-testid="left-running-cap">{cap}</span>}
                    {config && !config.shellOnly && (
                      <HarnessPill harness={config.provider} mark label={harnessName(config.provider)} data-testid="left-running-harness" />
                    )}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
        <ListEdges listRef={cardsRef} />
        </div>
      )}

      {/* On the page itself (the one menu part draws itself there): this
          list is inside a size container (styles.css .views). */}
      {contextMenu && (
        <ItemMenu
          label="Remote session"
          items={leftRunningMenu({
            config: pairDetachedEntry(contextMenu.entry, configs).kind,
            press: unavailableAssistantOf(configForDetachedEntry(contextMenu.entry, configs)) === undefined ? pressOf(cardStateOf(contextMenu.entry, view)) : null,
            onPress: () => { activateCard(contextMenu.entry) },
            onRemove: () => {
              // Every card may still have a holder there, an Ended one too (a holder with nothing launched in it, or with an away clock,
              // is listed and cannot be attached to): Remove ends it through its machine, and an End of a session that is gone ends nothing.
              void removeRemote(contextMenu.entry, true)
            },
          })}
          at={contextMenu.at}
          onClose={() => setContextMenu(null)}
          testId="left-running-menu"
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
          // A card with no state was kept under tmux: nothing here can end it on the machine it was left on, so the dialog says how.
          tmuxTarget={cardStateOf(modal.entry, view) === null ? tmuxExactTarget(modal.entry.sessionId) : null}
          onRemove={() => {
            const e = modal.entry
            setModal(null)
            // The menu's Remove (see removeRemote): one the helper keeps is ended on its own machine, one kept under tmux is only
            // forgotten, as this config no longer reaches it.
            void removeRemote(e, true)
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

/** 8 A left-running card's (2.1.3-beta.38 lane MENU38: the one menu part; 2.1.3-beta.42 REACH41 PR 7: by the card's state):
 *  its own press first, in its own word (Open, Continue, Try now; none while it reads Checking), refused while its saved config is
 *  gone or now points elsewhere; then Remove, which ends the remote session and forgets it. */
export const leftRunningMenu = (v: { config: 'paired' | 'deleted' | 'retargeted'; press: Press | null; onPress: () => void; onRemove: () => void }): MenuEntry[] => [
  ...(v.press === null ? [] : [{
    id: v.press, label: PRESS_WORD[v.press], run: v.onPress, testId: `left-running-menu-${v.press}`,
    why: v.config === 'paired' ? null : v.config === 'retargeted' ? 'Config changed' : 'Config deleted',
    hover: v.config === 'paired' ? PRESS_HOVER[v.press]
      : v.config === 'retargeted' ? 'The saved config for this remote now points at a different destination' : 'The saved config for this remote was deleted',
  }]),
  { id: 'remove', label: MENU_WORDS.remove, red: true, hover: 'Ends the remote session and forgets it', run: v.onRemove, testId: 'left-running-menu-remove' },
]

/** What each press says on its menu item's hover. */
const PRESS_HOVER: Record<Press, string> = {
  open: 'Reattach to the remote session',
  continue: 'Carry on its conversation in a new session',
  try: 'Look for the machine now',
}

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
 *  (main refuses that target too), so the only offer is Remove. One the session
 *  helper keeps is ended by it on the machine it was left on. One kept under
 *  tmux (`tmuxTarget`) is only forgotten: the dialog says where the session
 *  really is, so the user can end it there. */
function RetargetedConfigDialog({ label, was, now, tmuxTarget, onRemove, onCancel }: {
  label: string
  was: string
  now: string
  tmuxTarget: string | null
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
          subtitle={`It was left running on ${was}; the config has since been edited to ${now}. Resuming through it would land on the wrong destination, so this card can only be removed. ${tmuxTarget === null
            ? `Removing ends the session on ${was}, the machine it was left on, and forgets the card.`
            : `Removing forgets the card here; the remote session keeps running on ${was} until you end it there (tmux kill-session -t ${tmuxTarget}).`}`}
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
