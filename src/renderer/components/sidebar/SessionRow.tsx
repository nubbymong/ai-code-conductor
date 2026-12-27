import React, { useRef } from 'react'
import { useSessionStore, type Session } from '../../stores/sessionStore'
import { CARD_ALERTS, CardHarnessPill, CardStatePill, harnessName, rgbChannels, useHarnessFit, useSinceLabel, useWatchdogLeft } from './Badges'
import { cardConnOf, cardMeterClass, cardRunOf, cardStateOf, cardWorking } from './cardState'
import { useNotSetUpRule } from './useMachineNotSetUp'
import { tryGetRendererProvider } from '../../providers/core'
import { containerNameOf } from './transportBadge'
import { isAsleep, useSleepStore } from '../../stores/sleepStore'
import { useActiveStore } from '../../stores/activeStore'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { resolveAccountNameByEmail } from '../../../shared/account-chip-color'
import { useProviderAccountChip, useEmailChipColourKey } from '../../hooks/useAccountChip'
import { claudeTabArgMarks, extraArgsMark, type ExtraArgsMarks } from '../../../shared/extra-args-marks'
import { isClaudeCodeTab } from '../../hooks/useSwitchAccount'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { machineLabel, sessionMachine } from '../../utils/hostAccounts'
import { useTabLinkStore } from '../../stores/tabLinkStore'
import { useRegistryStore } from '../../stores/registryStore'
import { shortModelName } from '../../lib/claude-cli-options'
import { codexModelShown } from '../../../shared/model-registry'
import { codexModelSources } from '../../lib/codexComposer'
import { meterWidth } from '../../lib/meterWidth'
import { unavailableAssistantMessage, unavailableAssistantOf } from '../../../shared/providers/ids'

interface SessionRowProps {
  session: Session
  isActive: boolean
  needsAttention: boolean
  isRenaming: boolean
  renameValue: string
  renameRef: React.RefObject<HTMLInputElement | null>
  onRenameChange: (val: string) => void
  onRenameFinish: () => void
  onRenameCancel: () => void
  onClick: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  isSelected?: boolean
  isFocused?: boolean
  /** 1-based instance number among live sessions of the SAME config (#454),
   *  present only when that config has 2+ instances. Rendered as a muted "#2"
   *  after the name so otherwise-identical rows are tellable apart. */
  ordinal?: number
  /** Drag to reorder inside the card's own list (its group,
   *  or the loose list). The Sidebar owns the rules;
   *  the card only carries the handlers. */
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  /** The drop line, while a card of this list is dragged over
   *  this one: above it ('before') or below it ('after'). Only a drop that
   *  would move something draws it. */
  dropLine?: 'before' | 'after'
  /** 2.1.3-beta.33 lane SB (mockup v8): the search dims a card that does not
   *  match; nothing is taken out, so nothing moves. */
  dim?: boolean
}

/** A session's colour, from its identity: the colour of its thin line, its
 *  tab's dot and, when it is selected, its light. */
function identityOf(session: Pick<Session, 'identityColorKey' | 'color'>, theme: 'dark' | 'light'): string {
  return resolveIdentityColor(session.identityColorKey ?? bucketLegacyColorToKey(session.color), theme)
}

/** S31, S34; lane L16.3: the tab's extra CLI
 *  arguments mark (TabBar's ExtraArgsTabMark), beside the name: the inbound
 *  arrow of a session that loads a channel, or the slashed circle of saved
 *  arguments a start left out, each saying why. Always at full strength, never
 *  dimmed with the card (mockup v7 .mk). */
function ExtraArgsRowMark({ marks }: { marks: ExtraArgsMarks | null }) {
  const mark = extraArgsMark(marks)
  if (!mark) return null
  return (
    <span className="cd-mk text-[var(--text-secondary)]" title={mark.label} aria-label={mark.label} role="img" data-testid={`session-row-extra-args-mark-${mark.kind}`}>
      {mark.kind === 'left-out' ? (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          <path d="M3.8 12.2 12.2 3.8" />
        </svg>
      ) : (
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 1.5v8M4.8 6.5 8 9.7l3.2-3.2" />
          <path d="M2 10.5v3.5h12v-3.5" />
        </svg>
      )}
    </span>
  )
}

/**
 * What a card says of a live session: its state, its context figure, its account, its model and its effort. The
 * sidebar's card and every other card of a live tab read them here; what the app does not know is left undefined.
 * `needsAttention`: the card asks for the person now (cardState.ts attentionShown).
 */
export function useCardReadings(session: Session, needsAttention: boolean) {
  const theme = useResolvedTheme()
  // The card's one figure, read from its own record: the sidebar's list is not told of a status tick (lib/sessionsOn.ts).
  const contextPercent = useSessionStore((s) => (s.sessions.find((x) => x.id === session.id) ?? session).contextPercent)
  // Sleeping (canvas "Session sleep indicator"): Watchdog-only source, agent
  // sessions (owner calls, 2026-08-27; P3.10, row 46: a Codex session too,
  // now that the Watchdog watches it). Attention outranks the moon inside
  // isAsleep; the graceTick subscription re-derives when a dismiss grace
  // window expires without any other store change.
  const provider = session.provider ?? 'claude'
  const isClaude = provider === 'claude'
  const isCodex = provider === 'codex'
  const isAgentSession = !session.shellOnly && (isClaude || isCodex)
  const silentSince = useSleepStore((s) => s.silentSince[session.id])
  const dismissedAt = useSleepStore((s) => s.attentionDismissedAt[session.id])
  useSleepStore((s) => s.graceTick)
  // The raw store flag joins the prop: at the dismissal click the prop goes
  // false before the passive effect stamps the grace, so the prop alone would
  // flash the moon for one frame between those two moments.
  // 2.1.3-beta.44: what the session runs holds its card working, and awake.
  const running = useActiveStore((s) => s.running[session.id])
  const asleep =
    isAgentSession &&
    isAsleep({ silentSince, dismissedAt, needsAttention: needsAttention || session.needsAttention === true, running: !!running, now: Date.now() })
  // Active (owner call, 2026-08-27): the working mark while this agent
  // session works (stores/activeStore.ts: about a minute of no output, or its
  // turn's end, ends it): the inverse of the moon. A still state
  // (#555, plan 2.1.3-beta.32 D12): the mark holds; nothing loops. Precedence
  // ATTENTION > ACTIVE > SLEEP > idle. Agent sessions only, like the moon.
  // 2.1.3-beta.44: a session with agents, shells or watchers still running
  // counts as working too.
  const outputMoving = useActiveStore((s) => s.activeIds.has(session.id) || s.running[session.id] !== undefined)
  const working = cardWorking({ agent: isAgentSession, outputMoving, asleep, needsAttention: needsAttention || session.needsAttention === true })
  const notSetUp = useNotSetUpRule()(session)
  const state = cardStateOf(session, { needsAttention, working, asleep, notSetUp })
  // 2.1.3-beta.33 (lane V1; the approved "Notices and dialogs" mockup v1, its
  // re-attaching): while its session is not there yet (stores/tabLinkStore.ts)
  // the pill is the grey dots and the card asks nothing (its needs-you waits
  // for the session); a link that is off is the disconnected alert.
  const link = useTabLinkStore((s) => s.links[session.id])
  // Persistent account stamp -- resolved by LIVE email so a mid-session /login
  // that changes accountEmail immediately shows the right name/colour without
  // waiting for a respawn. Selector form (never destructure the whole store).
  // Phase 3 (harmonise-remote): an SSH session's live email arrives on its
  // /status ticks (accountEmail); the setup-sentinel snapshot
  // (sshRemoteAccount) is the fallback until the first tick, so remote cards
  // carry the same account line as local ones.
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountColourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  // P3.6 (row 20): a session that runs under a registry account carries that
  // account's identity on this line too, as the strip does. Only the chip and
  // its colour are read from the account list (hooks/useAccountChip): a change
  // elsewhere in it re-renders no card.
  const providerChip = useProviderAccountChip(session)
  const accountEmail = providerChip ? undefined : (session.accountEmail || session.sshRemoteAccount)
  // P3.6 (row 7): the colour is the account's identity's when the account
  // list names it (utils/accountChip), else the email override as before.
  const emailColourKey = useEmailChipColourKey(accountEmail, { profiles, overrides: accountColourOverrides }, session.accountColour)
  const accountName = providerChip
    ? providerChip.name
    : accountEmail
      ? resolveAccountNameByEmail(accountEmail, profiles, accountAliases)
      : null
  const accountDot = providerChip
    ? resolveIdentityColor(providerChip.colourKey, theme)
    : accountEmail
      ? resolveIdentityColor(emailColourKey, theme)
      : null
  const accountTitle = providerChip ? providerChip.title : accountEmail

  // The harness pill: effort only once a live tick (statusline / hooks) has
  // confirmed it (a spawn-time or persisted guess never shows), and the main
  // session's effort only (#561, lane L12 decides it; this only draws it).
  // Fast Mode's bolt only on a LIVE statusline fast_mode:true.
  // Review finding 23 (2.1.3-beta.33 lane SB): a Claude Code session's model
  // is named from its first draw as the status strip names it (the registry's
  // label, so the alias "fable" reads "Fable 5"), not the raw alias it was
  // started with; "default" names no model, and the pill is its logo alone.
  const registry = useRegistryStore((s) => s.registry)
  const reading = session.modelName ?? session.model ?? undefined
  const named = reading && isClaude && !session.shellOnly ? shortModelName(reading, registry) : reading
  // CXF38 (2.1.3-beta.38): a Codex session's model is named by its registry name
  // (codexModelShown, the rule the strip's Model pill reads: the footer's, the
  // reported, the config's), and its level shows only from a live reading
  // (the footer's or the reported one), never from its config alone.
  const codexCard = isCodex && !session.shellOnly
    ? codexModelShown(registry, codexModelSources(session), { configuredLevel: false })
    : null
  const model = codexCard ? (codexCard.name ?? undefined) : (named && named !== 'default' ? named : undefined)
  const effort = codexCard ? (codexCard.level ?? undefined) : (session.effortLive && session.effortLevel ? session.effortLevel : undefined)
  const fast = session.fastMode === true
  const account = accountName && accountDot ? { name: accountName, color: accountDot } : undefined
  return { contextPercent, provider, silentSince, running, state, link, account, accountName, accountDot, accountTitle, model, effort, fast }
}

/**
 * A session card (2.1.3-beta.32 lane L16), as the approved
 * "Sidebar session cards" mockup v7 draws it: the name and one pill for where
 * it runs and its state; the machine by its own name; the context bar and its
 * figure; the account, and the harness pill (logo, model, effort).
 *
 * A card is on or off. Selected, its own colour is switched on from its left
 * edge. Off (every other card) it steps back, by colour and never by opacity:
 * a dimmer left line, a lower surface, dimmer ink and weaker pills. A card
 * that needs you, or carries an alert (an error, a Watchdog retry or give-up,
 * a lost connection), is the exception: it keeps its line and its name.
 * Needs you also breathes amber in from the card's right edge, a lobe that is
 * gone before the card's centre, and its mark in the pill beats (three times,
 * as an asking signal: lib/windowMotion.ts). The styles are styles.css's card
 * block; nothing here animates by itself.
 */
export default function SessionRow({ session, isActive, needsAttention, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onClick, onContextMenu, isSelected, isFocused, ordinal, draggable, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd, dropLine, dim }: SessionRowProps) {
  const theme = useResolvedTheme()
  const identity = identityOf(session, theme)
  const conn = cardConnOf(session)
  const { contextPercent, provider, silentSince, running, state, link, accountName, accountDot, accountTitle, model, effort, fast } = useCardReadings(session, needsAttention)
  // The share used, the one the status strip shows: the tokens over Claude
  // Code's auto-compact level where the session has one below its window,
  // else over the window (statusContextReading). The card's
  // percentage, its meter and the meter's colour all read it, so the card
  // reads 64% where the strip reads "258k / 400k (1.0m)" and 64%.
  const pct = contextPercent ?? 0
  // The share as shown, a whole percent. The share itself is unrounded (the
  // tokens over the level or the window), so the meter's
  // colour reads the shown figure: 69.6 shows as 70% in the 70% colour, as
  // the strip does.
  const shownPct = Math.round(pct)

  const linking = link === 'attaching' || link === 'restarting'
  const sleptFor = useSinceLabel(state === 'sleeping' ? silentSince : null)
  const retryIn = useWatchdogLeft(state === 'retry' ? session.watchdog : undefined)
  const stateTime = state === 'sleeping' ? sleptFor : state === 'retry' ? retryIn : undefined

  const shownName = session.customName?.trim() || session.label
  // S31, S34: the tab's extra CLI arguments mark.
  const argMarks = isClaudeCodeTab(session) ? claudeTabArgMarks(session, window.electronPlatform) : null
  const harness = session.shellOnly ? 'shell' : provider
  const shell = session.shellOnly === true
  // An assistant this version does not have: the card says so, and shows no reading of a session of it.
  const missing = unavailableAssistantOf(session)
  const plain = shell || missing !== undefined
  const run = plain ? undefined : cardRunOf(running, tryGetRendererProvider(provider)?.shellCalled)

  // The machine, by its own name (L5's machineLabel), never a session's or a
  // config's: the machine record this session runs on once the machines are
  // read (the app reads them at its start: HostSignInNotice), else the host
  // it was started on. This computer is "Local".
  const remote = conn !== 'local'
  const machineName = useHostAccountsStore((s) => {
    if (!remote) return undefined
    const m = sessionMachine(session, s.machines)
    return m ? machineLabel(m) : undefined
  })
  const machine = remote ? (machineName ?? session.sshConfig?.host ?? '') : 'Local'
  const machineTitle = remote ? `${machine}${session.sshConfig ? `, ${session.sshConfig.username ? `${session.sshConfig.username}@` : ''}${session.sshConfig.host}` : ''}` : 'Local: this computer'

  const rowRef = useRef<HTMLSpanElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const fit = useHarnessFit(rowRef, pillRef, shell ? { selector: '.cd-mach-n', extra: 0 } : { selector: '.cd-acct-n', extra: 11 }, [model, effort, fast, accountName, shell, machine])

  // #398: when renaming, render a plain <div> (NOT a <button>) so the text input
  // is never nested inside interactive button content (invalid HTML / a11y).
  if (isRenaming) {
    return (
      <div className="session-card" data-renaming="true" aria-current={isActive ? 'true' : undefined} style={{ ['--sc' as string]: rgbChannels(identity) } as React.CSSProperties}>
        <span className="cd-rows">
          <span className="cd-top">
            <input
              ref={renameRef}
              value={renameValue}
              onChange={(e) => onRenameChange(e.target.value)}
              onBlur={onRenameFinish}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') onRenameFinish()
                if (e.key === 'Escape') onRenameCancel()
              }}
              onClick={(e) => e.stopPropagation()}
              className="cd-edit"
              aria-label="Name"
            />
          </span>
        </span>
      </div>
    )
  }

  const attention = state === 'waiting' && !linking
  const alert = CARD_ALERTS.has(state) || link === 'off'

  return (
    <button
      onClick={onClick}
      onContextMenu={onContextMenu}
      data-session-id={session.id}
      data-testid="session-card"
      // Alt+Up / Alt+Down move the card inside its list (the Sidebar's
      // list handles the keys, by the same rule as the drag).
      aria-keyshortcuts={draggable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      aria-current={isActive ? 'true' : undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`session-card w-full text-left${isFocused ? ' card-focus' : ''}`}
      style={{ ['--sc' as string]: rgbChannels(identity) } as React.CSSProperties}
      data-kind={harness}
      title={missing !== undefined ? unavailableAssistantMessage(missing) : undefined}
      data-state={state}
      data-link={link}
      data-attention={attention ? 'true' : undefined}
      data-alert={alert ? 'true' : undefined}
      data-asleep={state === 'sleeping' ? 'true' : undefined}
      data-picked={isSelected && !isActive ? 'true' : undefined}
      data-dim={dim ? '' : undefined}
    >
      {attention && (
        // Amber from the card's right edge, on a layer of its own: a lobe,
        // not a band, gone before the card's centre. It is the app's one
        // needs-you tint (injectAttentionStyles' .attention-pulse-bg): three
        // pulses, then its rest; still while the window has no focus.
        <span className="cd-need attention-pulse-bg" aria-hidden="true" data-testid="card-need-glow" />
      )}
      <span className="cd-rows" ref={rowRef}>
        <span className="cd-top">
          <span className="cd-nm">
            <span className="cd-name" title={session.customName?.trim() ? `${session.customName.trim()} · ${session.label}` : session.label}>{shownName}</span>
            {ordinal !== undefined && (
              <span className="session-ordinal meta" title={`Instance ${ordinal} of this config`} data-testid="session-row-ordinal">
                #{ordinal}
              </span>
            )}
            {/* Extra CLI arguments (S31, S34): the tab's channel mark, or
                its note that a start left the saved arguments out, here too. */}
            <ExtraArgsRowMark marks={argMarks} />
          </span>
          <CardStatePill conn={conn} state={state} time={stateTime} container={containerNameOf(session.sshConfig)} agent={harnessName(harness)} link={link} run={run} />
        </span>

        <span className="cd-mach meta" title={machineTitle} data-testid="card-machine">
          <span className="cd-mach-n">{machine}</span>
        </span>

        {/* The context bar and its figure. Terminal-only (shell) sessions have
            no reliable context signal, so neither shows for them. Unknown
            usage draws the empty track until the first statusline tick. The fill
            moves by the whole percent the figure shows (meterWidth), so a status
            line that leaves the figure alone leaves the width alone. */}
        {!plain && (
          <span className="cd-bar" data-testid="card-line2">
            <span className="cd-track" data-testid="context-meter-row">
              <span className={`meter-fill ${cardMeterClass(shownPct)}`} style={{ width: meterWidth(pct) }} data-testid="context-meter-fill" />
            </span>
            <span className="cd-pct meta" data-testid="card-percent">{contextPercent != null ? `${shownPct}%` : ''}</span>
          </span>
        )}

        {/* The account, when it is known (an email, or a registry account). */}
        {!plain && accountName && (
          <span className="cd-acct" data-testid="card-line3">
            {accountDot && (
              <span data-testid="account-dot" className="cd-acct-dot" style={{ backgroundColor: accountDot }} role="img" aria-label={`Account: ${accountName}`} title={accountTitle} />
            )}
            <span className="cd-acct-n meta" title={accountTitle} data-testid="account-name">{accountName}</span>
          </span>
        )}

        <span className="cd-model">
          <CardHarnessPill harness={harness} model={plain ? undefined : model} effort={plain ? undefined : effort} fast={fast} fit={fit.fit} room={fit.room} snap={fit.snap} pillRef={pillRef} />
        </span>
      </span>
      {dropLine && (
        // Where the dragged card would land. Drawn only for a
        // drop that moves something, inside the dragged card's own list, and
        // drawn last so nothing on the card covers it.
        <span
          aria-hidden="true"
          data-testid="drop-line"
          data-place={dropLine}
          className="cd-drop"
          style={{ [dropLine === 'before' ? 'top' : 'bottom']: 0 }}
        />
      )}
    </button>
  )
}

