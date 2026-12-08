import React from 'react'
import { Session } from '../../stores/sessionStore'
import { FadeSlot, MoonBadge, SessionTypeBadge, TransportBadge, WatchdogBadge, WorkingBadge } from './Badges'
import { containerNameOf, resolveTransportBadge } from './transportBadge'
import { isAsleep, useSleepStore } from '../../stores/sleepStore'
import { useActiveStore } from '../../stores/activeStore'
import { type SessionState } from '../ui/StatusDot'
import { EffortPill } from '../ui/EffortPill'
import { FastBolt } from '../ui/FastBolt'
import { StatusPill } from '../ui/StatusPill'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../shared/identity-colors'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { resolveAccountNameByEmail } from '../../../shared/account-chip-color'
import { useProviderAccountChip, useEmailChipColourKey } from '../../hooks/useAccountChip'
import { claudeTabArgMarks, extraArgsMark, type ExtraArgsMarks } from '../../../shared/extra-args-marks'
import { isClaudeCodeTab } from '../../hooks/useSwitchAccount'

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
  /** planning #542: drag to reorder inside the card's own list (its group,
   *  its section's loose list, or the loose list). The Sidebar owns the rules;
   *  the card only carries the handlers. */
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  /** planning #542: the drop line, while a card of this list is dragged over
   *  this one: above it ('before') or below it ('after'). Only a drop that
   *  would move something draws it. */
  dropLine?: 'before' | 'after'
}

// Map store SessionStatus -> UI SessionState (see ui/StatusDot). error wins over
// needsAttention (spec section 10 priority: error > awaiting > running).
function toSessionState(status: Session['status'], needsAttention: boolean): SessionState {
  if (status === 'error') return 'error'
  if (needsAttention) return 'awaiting'
  switch (status) {
    case 'working':      return 'running'
    case 'idle':         return 'idle'
    case 'complete':     return 'idle'
    case 'disconnected': return 'background'
    default:             return 'idle'
  }
}

function meterClass(pct: number): string {
  if (pct > 85) return 'meter-danger'
  if (pct >= 70) return 'meter-warn'
  return 'meter-neutral'
}

/** aicc_planning #544 part 2 (S31, S34; lane L16.3): the tab's extra CLI
 *  arguments mark (TabBar's ExtraArgsTabMark), on the row: the inbound arrow
 *  of a session that loads a channel, or the slashed circle of saved
 *  arguments a start left out, each saying why. In the secondary text
 *  colour, not the muted one: an attention card's pulse leaves only its
 *  .meta and ordinal readable in muted text (token-contrast.test.ts). */
function ExtraArgsRowMark({ marks }: { marks: ExtraArgsMarks | null }) {
  const mark = extraArgsMark(marks)
  if (!mark) return null
  return (
    <span className="shrink-0 inline-flex text-[var(--text-secondary)]" title={mark.label} aria-label={mark.label} role="img" data-testid={`session-row-extra-args-mark-${mark.kind}`}>
      {mark.kind === 'left-out' ? (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="8" cy="8" r="6" />
          <path d="M3.8 12.2 12.2 3.8" />
        </svg>
      ) : (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 1.5v8M4.8 6.5 8 9.7l3.2-3.2" />
          <path d="M2 10.5v3.5h12v-3.5" />
        </svg>
      )}
    </span>
  )
}

export default function SessionRow({ session, isActive, needsAttention, isRenaming, renameValue, renameRef, onRenameChange, onRenameFinish, onRenameCancel, onClick, onContextMenu, isSelected, isFocused, ordinal, draggable, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd, dropLine }: SessionRowProps) {
  const theme = useResolvedTheme()
  const identity = resolveIdentityColor(session.identityColorKey ?? bucketLegacyColorToKey(session.color), theme)
  const st = toSessionState(session.status, needsAttention)
  // The share used, the one the status strip shows: the tokens over Claude
  // Code's auto-compact level where the session has one below its window,
  // else over the window (planning #525, statusContextReading). The card's
  // percentage, its meter and the meter's colour all read it, so the card
  // reads 64% where the strip reads "258k / 400k (1.0m)" and 64%.
  const pct = session.contextPercent ?? 0
  // The share as shown, a whole percent. The share itself is unrounded (the
  // tokens over the level or the window, planning #524), so the meter's
  // colour reads the shown figure: 69.6 shows as 70% in the 70% colour, as
  // the strip does.
  const shownPct = Math.round(pct)

  // Sleeping (canvas "Session sleep indicator"): Watchdog-only source, agent
  // sessions (owner calls, 2026-08-27; P3.10, row 46: a Codex session too,
  // now that the Watchdog watches it). Attention outranks the moon inside
  // isAsleep; the graceTick subscription re-derives when a dismiss grace
  // window expires without any other store change.
  const provider = session.provider ?? 'claude'
  const isAgentSession = !session.shellOnly && (provider === 'claude' || provider === 'codex')
  const silentSince = useSleepStore((s) => s.silentSince[session.id])
  const dismissedAt = useSleepStore((s) => s.attentionDismissedAt[session.id])
  useSleepStore((s) => s.graceTick)
  // The raw store flag joins the prop: at the dismissal click the prop goes
  // false before the passive effect stamps the grace, so the prop alone would
  // flash the moon for one frame between those two moments.
  const asleep =
    isAgentSession &&
    isAsleep({ silentSince, dismissedAt, needsAttention: needsAttention || session.needsAttention === true, now: Date.now() })
  // Active (owner call, 2026-08-27): the working chip while this agent
  // session's PTY output is moving: the inverse of the moon. A still state
  // (#555, plan 2.1.3-beta.32 D12): the chip holds, and the context bar's sweep
  // is gone. Precedence ATTENTION > ACTIVE > SLEEP > idle: attention and sleep both
  // suppress it (sleep can't co-occur anyway: moving vs. 120s silent). Agent
  // sessions only, like the moon (P3.10, row 46: Codex's too).
  const outputMoving = useActiveStore((s) => s.activeIds.has(session.id) || s.subflowIds.has(session.id)) // or its sub-flows run (D52, #562)
  const showActive =
    isAgentSession &&
    outputMoving &&
    !asleep &&
    !(needsAttention || session.needsAttention === true)
  // The name the card shows, and the floor of its column: about ten
  // characters, or the name's own length and one more when shorter (in `ch`
  // of the name's own type size, set on .nm). The grid's name column is 1fr
  // with .nm's min-width as its floor, so the badge column (auto) can no
  // longer take the whole row; the badges wrap instead (2.1.3-beta.18 release
  // smoke: ATTENTION, SSH, the working mark, the type mark and XHIGH left
  // "S18 Ubuntu A" as "S..").
  const shownName = session.customName?.trim() || session.label
  // aicc_planning #544 part 2 (S31, S34): the tab's extra CLI arguments mark.
  const argMarks = isClaudeCodeTab(session) ? claudeTabArgMarks(session, window.electronPlatform) : null
  const nameFloorCh = Math.min(10, Array.from(shownName).length + 1)
  const providerLabel = session.shellOnly ? 'shell' : (session.provider ?? 'claude')
  const metaLine = `${session.modelName ?? session.model ?? ''}${providerLabel ? ` · ${providerLabel}` : ''}`.trim()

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
  // P3.6 (row 20): a session that runs under a registry account (Codex)
  // carries that account's identity on this line too, as the strip does.
  // Only the chip and its colour are read from the account list
  // (hooks/useAccountChip): a change elsewhere in it re-renders no card.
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

  // #398: when renaming, render a plain <div> (NOT a <button>) so the text input
  // is never nested inside interactive button content (invalid HTML / a11y).
  if (isRenaming) {
    return (
      <div className="session-card" style={{ gridTemplateColumns: '1fr' }}>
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
          className="w-full bg-base border border-blue rounded px-1.5 py-0.5 text-xs text-text outline-none min-w-0"
        />
      </div>
    )
  }

  // Selection channel: inset box-shadow rail -- no layout shift (no padding math).
  // inactive: muted 3px rail only. multi-select: muted rail + light tint.
  // active: full identity rail + tint + border + elevation.
  const identityMuted = `color-mix(in srgb, ${identity} 55%, transparent)`
  const selectedStyle: React.CSSProperties = isActive
    ? {
        backgroundColor: identity + '20',
        borderColor: identityMuted,
        boxShadow: `inset 4px 0 0 ${identity}, 0 2px 8px rgba(0,0,0,.22)`,
      }
    : isSelected
    ? {
        backgroundColor: identity + '12',
        boxShadow: `inset 3px 0 0 ${identityMuted}`,
      }
    : {
        boxShadow: `inset 3px 0 0 ${identityMuted}`,
      }

  return (
    <button
      onClick={onClick}
      onContextMenu={onContextMenu}
      data-session-id={session.id}
      // Alt+Up / Alt+Down move the card inside its list (the Sidebar's
      // list handles the keys, by the same rule as the drag).
      aria-keyshortcuts={draggable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`session-card w-full text-left transition-all duration-150 group relative overflow-hidden ${
        isActive ? 'text-text' : 'text-subtext0 hover:text-text'
      } ${isFocused ? 'card-focus' : ''}`}
      style={selectedStyle}
      data-attention={st === 'awaiting' ? 'true' : undefined}
      onMouseEnter={(e) => { if (!isActive && !isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = identity + '12' }}
      onMouseLeave={(e) => { if (!isActive && !isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = '' }}
    >
      {st === 'awaiting' && (
        <div className="absolute inset-0 rounded-md attention-pulse-bg" style={{ backgroundColor: identity }} />
      )}

      {/* Line 1, col 2: name + (non-default) provider/ssh badges + optional
          v1.5.9 account alias. The project name keeps the higher visual weight;
          the alias sits to the right in non-bold text-secondary. Truncation
          priority comes from order, not from min-width inheritance: .nm has
          overflow:hidden, so whichever child sits past .nm's right edge gets
          clipped. The alias is the rightmost child, so it clips first; the
          project-name span stays at its content width and never ellipses on
          its own. If a future change inserts something to the right of the
          alias, that new element will be the one to clip -- reorder
          deliberately or add min-w-0 + flex-shrink rules at that point. */}
      <span className="nm relative z-10 row-start-1 flex items-center gap-1.5 text-[13px]" style={{ minWidth: `${nameFloorCh}ch` }}>
        <span className="text-[13px] truncate" style={{ fontWeight: isActive ? 700 : 600, opacity: asleep ? 0.7 : undefined }} title={session.customName?.trim() ? `${session.customName.trim()} · ${session.label}` : session.label}>{shownName}</span>
        {ordinal !== undefined && (
          <span
            className="session-ordinal shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]"
            title={`Instance ${ordinal} of this config`}
            data-testid="session-row-ordinal"
          >
            #{ordinal}
          </span>
        )}
        {/* aicc_planning #544 part 2 (S31, S34): the tab's channel mark, or
            its note that a start left the saved arguments out, here too. */}
        <ExtraArgsRowMark marks={argMarks} />
      </span>

      {/* Line 1, col 3: status pill only. The account colour dot lives on line 3
          next to the account name; the old right-side account dot + identity chip
          were redundant with that dot and the card's left identity rail. */}
      <span className="relative z-10 row-start-1 flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 justify-self-end">
        <StatusPill state={st} />
        {/* Session TYPE, in one place on every card (canvas review 2026-08-19).
            Transport first (SSH, or SSH+tmux — the link icon), then the type
            icon, then effort. A local Claude Code session used to be marked
            by having NOTHING here while Codex and Shell had an icon after the
            name and SSH had a text badge in the same spot: four treatments,
            with the common case as the odd one out. The name column gets its
            full width back. */}
        {/* ONE transport chip (phase 6): a container session shows the container
            mark INSTEAD of an SSH one — it is a third transport, not a sticker
            on top of the second. A LIVE card uses the remote's REPORTED wrap
            (sshTmuxPersistent), not the config's intent. */}
        <TransportBadge
          kind={resolveTransportBadge({
            isSsh: session.sessionType === 'ssh',
            ssh: session.sshConfig,
            persistent: session.sshTmuxPersistent === true || session.remoteVia === 'helper',
          })}
          container={containerNameOf(session.sshConfig)}
          keeper={session.remoteVia === 'helper' ? 'helper' : 'tmux'}
        />
        {/* Moon BESIDE the type badge (variant B): the type mark stays — the
            moon is additional Watchdog state, not a replacement identity. The
            working pill is its inverse and shares the slot (mutually exclusive:
            asleep vs. moving). Both ride a FadeSlot (RC8) so they ease in/out
            instead of popping — the slot keeps the exiting chip mounted for
            its fade even after the backing store value clears. */}
        <FadeSlot show={asleep && silentSince != null}>
          {silentSince != null && <MoonBadge sinceMs={silentSince} />}
        </FadeSlot>
        <FadeSlot show={showActive}>
          <WorkingBadge agent={provider === 'codex' ? 'Codex' : 'Claude'} />
        </FadeSlot>
        <SessionTypeBadge kind={session.shellOnly ? 'shell' : (session.provider ?? 'claude') === 'codex' ? 'codex' : 'claude'} />
        <WatchdogBadge watchdog={session.watchdog} />
        {/* Graceful-fail: show effort ONLY once a live tick (statusline / hooks)
            has confirmed it. A spawn-time or persisted guess (e.g. a default
            xhigh) is suppressed until effortLive flips, so the card never shows
            a stale/wrong level. */}
        {session.effortLive && session.effortLevel && <EffortPill level={session.effortLevel} />}
        {/* Fast Mode bolt -- only on a LIVE statusline fast_mode:true (verified
            per-session). Grouped with the effort pill as the model's run-mode
            indicators; clears automatically when /fast is toggled off. */}
        {session.fastMode === true && <FastBolt />}
      </span>

      {/* Line 2: model meta + right-aligned context %. One grid child spanning
          the full 2-column grid (1 / 3) so it aligns under the name in column 1.
          The meter is NOT here: it used to sit between the meta and the % as a
          flex-basis-0 item, so a long model name ("Opus 5 (1M context)") filled
          the row's natural width, left no positive free space to grow into, and
          the bar rendered 0px wide — it only ever showed for short model names.
          It now lives on its own full-width bottom row (below). */}
      <div className="relative z-10 row-start-2 flex items-center gap-2" style={{ gridColumn: '1 / 3', opacity: asleep ? 0.7 : undefined }} data-testid="card-line2">
        <span className="meta truncate flex-1 min-w-0" title={metaLine}>{metaLine}</span>
        {/* Context % is Claude-session telemetry. Terminal-only (shell)
            sessions don't have a reliable context signal — the statusline bridge
            can leak a stale/foreign percentage onto them — so hide the % (and the
            meter row below) for shell sessions until there's proper integration.
            The model · mode meta stays. */}
        {!session.shellOnly && (
          <span className="meta w-9 text-right tabular-nums shrink-0">
            {session.contextPercent != null ? `${shownPct}%` : ''}
          </span>
        )}
      </div>

      {/* Line 3: account on its own row, under the model (spans 1 / 3 so it aligns
          under the name/meta and never clips the way the cramped line-2 chip did).
          Rendered only when the account is known (an email, or a Codex session's
          registry account) so accountless sessions stay 2 lines. */}
      {accountName && (
        <div className="relative z-10 row-start-3 flex items-center gap-1.5 min-w-0" style={{ gridColumn: '1 / 3', opacity: asleep ? 0.7 : undefined }} data-testid="card-line3">
          {accountDot && (
            <span data-testid="account-dot" className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accountDot }} role="img" aria-label={accountName ? `Account: ${accountName}` : 'Account'} title={accountTitle} />
          )}
          <span className="meta truncate min-w-0" style={{ color: 'var(--text-muted)' }} title={accountTitle} data-testid="account-name">
            {accountName}
          </span>
        </div>
      )}

      {/* Bottom rule: the context meter on its OWN full-span grid row, under the
          account line when present (row 4; row 3 for accountless cards — set
          explicitly so no empty 2px-gap row appears). Nothing shares the row, so
          no model-name length can squeeze the bar out again. 3px tall + the 2px
          row-gap ≈ 5px of extra card height. Same shell gate as the % above.
          Unknown usage renders the empty track (0% fill), matching the old
          empty-bar behaviour until the first statusline tick. */}
      {!session.shellOnly && (
        <div
          className={`relative z-10 h-[3px] rounded-full overflow-hidden ${accountName ? 'row-start-4' : 'row-start-3'}`}
          style={{ gridColumn: '1 / 3', background: 'var(--surface-sunken)' }}
          data-testid="context-meter-row"
        >
          <div
            className={`meter-fill ${meterClass(shownPct)}`}
            style={{ width: `${pct}%` }}
            data-testid="context-meter-fill"
          />
        </div>
      )}
      {dropLine && (
        // planning #542: where the dragged card would land. Drawn only for a
        // drop that moves something, inside the dragged card's own list, and
        // drawn last so the attention tint never covers it.
        <span
          aria-hidden="true"
          data-testid="drop-line"
          data-place={dropLine}
          className="absolute left-0 right-0 h-0.5 rounded-full pointer-events-none"
          style={{ [dropLine === 'before' ? 'top' : 'bottom']: 0, background: 'var(--accent)' }}
        />
      )}
    </button>
  )
}
