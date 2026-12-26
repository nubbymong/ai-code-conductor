import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { CardRun } from './cardState'
import type { PersistentKeeper, TransportBadgeKind } from './transportBadge'
import { linkSay, type TabLinkState } from '../../stores/tabLinkStore'
import { DEFAULT_PROVIDER_ID, isProviderId, unknownAssistantName } from '../../../shared/providers'
import { tryGetRendererProvider } from '../../providers/core'
import { PortalOnScreen, useOnChange } from '../../stores/paneOcclusionStore'

/** How long an exiting chip stays mounted for its fade-out. Slightly over the
 *  220ms CSS animation so the last frame always paints before unmount. */
export const FADE_OUT_MS = 240

/**
 * Soft enter/exit for the presence chips (moon + working pill, RC8): the flags
 * they key on flip abruptly (a silence latch, a 2.5s output window), and a
 * chip popping in/out of the badge row reads as flicker. The slot fades AND
 * collapses its width so neighbours slide rather than jump. On exit it keeps
 * the LAST-rendered child on screen for the fade — the store value backing the
 * chip (e.g. the moon's silentSince) is usually gone the frame the flag
 * clears. Reduced motion: the CSS disables the animations and snaps the exit
 * state, so chips appear/disappear instantly as before.
 */
export function FadeSlot({ show, children }: { show: boolean; children: React.ReactNode }) {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(show ? 'in' : 'gone')
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const lastChildren = useRef<React.ReactNode>(null)
  if (show) lastChildren.current = children
  useEffect(() => {
    if (show) {
      setPhase('in')
      return
    }
    if (phaseRef.current === 'gone') return
    setPhase('out')
    const t = setTimeout(() => setPhase('gone'), FADE_OUT_MS)
    return () => clearTimeout(t)
  }, [show])
  if (phase === 'gone') return null
  return (
    <span
      className={`fade-slot ${phase === 'out' ? 'fade-slot-out' : 'fade-slot-in'}`}
      data-testid="fade-slot"
      data-phase={phase}
    >
      {lastChildren.current}
    </span>
  )
}

export function ClaudeBadge({ needsAttention }: { needsAttention: boolean }) {
  const isWorking = !needsAttention
  return (
    <div
      className={`flex items-center justify-center w-4 h-4 rounded shrink-0 transition-colors ${
        isWorking ? 'bg-peach/20 text-peach' : 'bg-blue/20 text-blue'
      }`}
      title={isWorking ? 'Claude is working' : 'Waiting for input'}
    >
      <ClaudeGlyph size={10} />
    </div>
  )
}

export function ShellBadge() {
  return (
    <div
      className="flex items-center justify-center w-4 h-4 rounded shrink-0 bg-sky/15 text-sky"
      title="Terminal only"
      data-testid="type-badge-shell"
    >
      {/* Prompt chevron + a solid block cursor (canvas review 2026-08-19,
          option C). Replaces the code-brackets glyph, which read as "code"
          rather than "a shell" and, in grey, as disabled next to the tinted
          Claude and Codex chips. Sky is the terminal's own hue: peach Claude,
          mauve Codex, sky terminal — SSH stays blue and tmux green, so the
          transport family never shares a colour with the type family. */}
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polyline points="4 6 10 12 4 18" fill="none" />
        <rect x="12.5" y="14.5" width="8" height="4" rx="1" stroke="none" />
      </svg>
    </div>
  )
}

export function SshBadge() {
  return (
    <div
      className="flex items-center justify-center h-4 px-1 rounded shrink-0 bg-blue/15 text-blue"
      title="SSH session"
      style={{ fontSize: '8px', fontWeight: 700, letterSpacing: '0.5px' }}
      data-testid="ssh-badge"
    >
      SSH
    </div>
  )
}

/** The persistence chip's title, by what keeps the session (2.1.3-beta.19
 *  section 1.2): a session the session helper keeps names it; a saved config
 *  whose path nothing has decided yet names both (transportBadge.ts
 *  persistentKeeperOf). */
export const PERSISTENT_TITLE: Record<PersistentKeeper, string> = {
  helper: 'Persistent SSH session, kept by the session helper on its machine until you end it; a dropped connection or a quit reattaches',
  tmux: 'Persistent SSH session — kept alive in tmux; a dropped connection reattaches',
  // A config nothing has started or left running: its next start goes through the session helper (a tmux session is only ever one an earlier version left).
  either: 'Persistent SSH session, kept on its machine by the session helper where that machine keeps sessions (its card on the Machines page says); a dropped connection reattaches',
  // Its sessions go through the helper on a machine that does not keep them.
  notKept: 'SSH Persistent, but not kept on its machine (no re-attach; its card on the Machines page says why): a session ends when you close its tab or quit, and its next start carries on with its conversation',
}

/**
 * The header pill's title for a tab through
 * the session helper that is not kept until it is ended, by how the helper
 * holds it (the flow state at its start: utils/keptByHelper.ts
 * noteHelperHold). `anchored`: from a connection kept open for it, on a
 * machine whose logind ends a login's processes, so its session ends with
 * that connection. `notKept`: an SSH Persistent tab its machine does not keep.
 */
export function throughHelperTitle(hold: { anchored: boolean; notKept: boolean }): string {
  if (hold.notKept && hold.anchored) return 'SSH Persistent, but not kept on its machine, which ends your processes when you log out (no re-attach): the session is held by a connection kept open for it, so it ends with that connection, when you close the tab or when you quit, and its next start carries on with its conversation.'
  if (hold.notKept) return 'SSH Persistent, but not kept on its machine (no re-attach; its card on the Machines page says why): a dropped connection comes back within about 95 seconds with what you missed; closing the tab or quitting ends it, and its next start carries on with its conversation.'
  if (hold.anchored) return 'Remote session over SSH through the session helper on its machine, held by a connection kept open for it, because its machine ends your processes when you log out: a lost connection ends it, and so does closing the tab.'
  return 'Remote session over SSH through the session helper on its machine: a dropped connection comes back within about 95 seconds with what you missed; closing the tab ends it.'
}

// SSH tmux enhancement (item 9): a distinct badge for a PERSISTENT SSH session
// (one a dropped connection does not end: kept in a tmux wrapper, or, from
// 2.1.3-beta.19, by the session helper on its machine), so persistent vs.
// plain SSH is legible at a glance in the list. The chain-link glyph reads as
// "stays connected"; the green tint matches the header persistence indicator.
export function SshPersistentBadge({ keeper = 'tmux' }: { keeper?: PersistentKeeper } = {}) {
  return (
    <div
      className="flex items-center justify-center h-4 px-1 gap-0.5 rounded shrink-0 bg-green/15 text-green"
      title={PERSISTENT_TITLE[keeper]}
      style={{ fontSize: '8px', fontWeight: 700, letterSpacing: '0.5px' }}
      data-testid="ssh-persistent-badge"
    >
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </svg>
      SSH
    </div>
  )
}

// SSH Persistent (resume liveness): an AMBER counter of VERIFIED-live detached
// sessions re-attachable for this config — i.e. sessions the user left running on
// the host that a liveness probe has confirmed are still there. COMPOSES with the
// SshPersistentBadge (it does not replace it). Rendered only when count > 0.
export function SshReattachBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <div
      className="flex items-center justify-center h-4 px-1 gap-0.5 rounded shrink-0 bg-peach/15 text-peach"
      title={`${count} running session${count === 1 ? '' : 's'} left on the host — resume from Left running, at the foot of the Running tab`}
      style={{ fontSize: '8px', fontWeight: 700, letterSpacing: '0.5px' }}
      data-testid="ssh-reattach-badge"
    >
      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
        <path d="M3 3v5h5" />
      </svg>
      {count}
    </div>
  )
}

/** The tooltip a container transport chip carries everywhere. The engine's
 *  brand name is deliberately absent from every user-visible string (owner
 *  call, signed-off startup mockup): the app supports two engines and the
 *  badge states the HOP, not the vendor. */
export const CONTAINER_BADGE_TITLE = 'Container session over SSH'

export function containerBadgeTitle(container?: string): string {
  return container ? `${CONTAINER_BADGE_TITLE} — ${container}` : CONTAINER_BADGE_TITLE
}

/** The container mark, at the size each surface needs. Stroke-drawn cargo stack
 *  over a wave — the signed-off startup mockup's glyph (`row-rocky-podman`),
 *  which still reads at 11px where a filled whale silhouette mushed. */
export function ContainerGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3.5" y="10" width="3.6" height="3.6" />
      <rect x="8.6" y="10" width="3.6" height="3.6" />
      <rect x="13.7" y="10" width="3.6" height="3.6" />
      <rect x="8.6" y="4.9" width="3.6" height="3.6" />
      <path d="M2 17.2c2.2 2.6 7 3.6 11 2.4 3.4-1 5.6-3 6.8-5.6 1 .2 1.9 0 2.2-.6" />
    </svg>
  )
}

// Container-over-SSH transport badge (phase 6; supersedes the composing
// DockerBadge of harmonise-remote Phase 3). A session whose effective runtime
// is a container REPLACES the SSH / SSH-Persistent chip with this one — it is a
// third transport, not an extra sticker: main never tmux-wraps a container
// session (pty-manager: `detachable !== false && !isContainerSession`), so the
// old pairing could only ever read "SSH" + "container", two chips for one fact.
// A 16px teal square, LOGO ONLY: teal keeps it clear of SSH's blue, tmux's
// green and the terminal's sky, and the engine name appears nowhere in the UI.
// The container name lives in the tooltip, not inline (row width).
export function SshContainerBadge({ container }: { container?: string }) {
  return (
    <div
      className="flex items-center justify-center w-4 h-4 rounded shrink-0 bg-teal/15 text-teal"
      title={containerBadgeTitle(container)}
      data-testid="ssh-container-badge"
    >
      <ContainerGlyph size={11} />
    </div>
  )
}

/**
 * The SSH row's ONE transport chip, chosen by `resolveTransportBadge`. Every
 * surface that shows transport renders this, so ConfigRow, Quick Start, the
 * running-session cards and the startup page cannot drift apart again.
 */
export function TransportBadge({ kind, container, keeper }: { kind: TransportBadgeKind; container?: string; keeper?: PersistentKeeper }) {
  if (kind === 'container') return <SshContainerBadge container={container} />
  if (kind === 'persistent') return <SshPersistentBadge keeper={keeper} />
  if (kind === 'ssh') return <SshBadge />
  return null
}

export function CodexBadge() {
  return (
    <div
      className="flex items-center justify-center w-4 h-4 rounded shrink-0 bg-mauve/20 text-mauve"
      title="Codex"
      data-testid="type-badge-codex"
    >
      {/*
        OpenAI-style mark: rounded lobed outline with a centred plus
        cross, drawn into the same 10x10 viewBox the Claude badge uses
        so layout stays identical. (Not the literal six-arc OpenAI
        rosette -- a simplified glyph that still reads as "OpenAI" at
        the 10px sidebar size where the rosette's detail would mush.)
        Mauve, not green: green is tmux's colour (canvas review 2026-08-19).
      */}
      <CodexGlyph size={10} />
    </div>
  )
}

/** The second harness's glyph alone, at any size: the badge above and ProviderMark
 *  draw the same mark, so a surface that needs it bigger never redraws it. Its
 *  drawing is its window descriptor's icon (HarnessGlyph). */
export function CodexGlyph({ size = 10 }: { size?: number }) {
  return <HarnessGlyph harness="codex" size={size} />
}

/** The Claude Code glyph alone, at any size (see CodexGlyph). */
export function ClaudeGlyph({ size = 10 }: { size?: number }) {
  return <HarnessGlyph harness="claude" size={size} />
}

/**
 * A provider's mark at the size a surface needs: the session type badges'
 * own tile and glyph (peach Claude, mauve Codex), sized up. Settings,
 * Accounts and anything else that names a provider use this, so a provider
 * looks the same wherever it appears. `mono` draws the glyph alone, larger,
 * in the muted text colour and with no tinted tile: the Accounts page's
 * small, calm mark beside an account's name.
 */
export function ProviderMark({ providerId, size = 16, title, mono = false }: { providerId: 'claude' | 'codex'; size?: number; title?: string; mono?: boolean }) {
  const glyph = Math.round(size * (mono ? 0.85 : 0.625))
  const radius = Math.max(4, Math.round(size * 0.25))
  const tone = mono ? '' : providerId === 'codex' ? 'bg-mauve/20 text-mauve' : 'bg-peach/20 text-peach'
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 ${tone}`}
      style={{ width: size, height: size, borderRadius: mono ? undefined : radius, color: mono ? 'var(--text-muted)' : undefined }}
      title={title}
      aria-hidden={title ? undefined : true}
      data-testid={`provider-mark-${providerId}`}
    >
      <HarnessGlyph harness={providerId} size={glyph} />
    </span>
  )
}

/**
 * The session TYPE badge — exactly one per row, always in the same place.
 *
 * Before this a Claude Code session had no icon at all, Codex and Shell had
 * one inline after the name, and SSH/tmux was a separate text badge in the
 * same spot: four treatments across five cards, and the common case marked
 * by absence. Now every row shows its type here (canvas review 2026-08-19,
 * "one home, every type"); SSH/tmux stay separate badges — they are the
 * transport, not the type — and sit immediately left of this.
 */
export function SessionTypeBadge({ kind }: { kind: 'claude' | 'codex' | 'shell' }) {
  if (kind === 'shell') return <ShellBadge />
  if (kind === 'codex') return <CodexBadge />
  return <ClaudeTypeBadge />
}

/** Claude Code, as a TYPE mark: fixed peach, never attention-coloured. The
 *  older ClaudeBadge above flips colour with attention state and is kept for
 *  the callers that want that. */
export function ClaudeTypeBadge() {
  return (
    <div
      className="flex items-center justify-center w-4 h-4 rounded shrink-0 bg-peach/20 text-peach"
      title="Claude Code"
      data-testid="type-badge-claude"
    >
      <ClaudeGlyph size={10} />
    </div>
  )
}

function formatWatchdogCountdown(totalSeconds: number): string {
  if (totalSeconds >= 3600) return `${Math.round(totalSeconds / 3600)}h`
  if (totalSeconds >= 60) return `${Math.round(totalSeconds / 60)}m`
  return `${Math.max(0, totalSeconds)}s`
}

/* ==========================================================================
   The session card's two pills (2.1.3-beta.32, lane L16), as
   the approved "Sidebar session cards" mockup v7 draws them (v6, approved
   with note a7 on canvas 6c79d992240ffd63898464e0, review R6, plus the
   Services R1 amendment: the harness pill is one flat dark pill, its logo in
   the harness colour).
   ========================================================================== */

/** What a card says of its session, one state at a time. */
export type CardState = 'working' | 'sleeping' | 'waiting' | 'idle' | 'ended' | 'error' | 'disconnected' | 'retry' | 'gaveup'
/** Where a session runs: this computer, SSH, SSH Persistent kept by the
 *  session helper or in tmux, SSH Persistent its machine does not keep
 *  (mockup v7 'unkept'), or a container over SSH. */
export type CardConn = 'local' | 'ssh' | 'helper' | 'tmux' | 'unkept' | 'box'

/** The states a card that is off still says at full strength, besides
 *  needs you: it is not dimmed with the rest (mockup v7 R.ALERT). */
export const CARD_ALERTS: ReadonlySet<CardState> = new Set<CardState>(['error', 'disconnected', 'retry', 'gaveup'])

/** A state, for a reader and on a rest of the pointer (never drawn as text). */
export const CARD_STATE_SAY: Readonly<Record<CardState, string>> = {
  working: 'working', sleeping: 'sleeping', waiting: 'needs you', idle: 'idle', ended: 'ended',
  error: 'error', disconnected: 'disconnected', retry: 'Watchdog retry', gaveup: 'Watchdog gave up',
}
/** Where it runs, for a reader and on a rest of the pointer. */
export const CARD_CONN_SAY: Readonly<Record<CardConn, string>> = {
  local: 'This computer', ssh: 'SSH', helper: 'SSH Persistent, kept by the session helper',
  tmux: 'SSH Persistent, kept in tmux', unkept: 'SSH Persistent, not kept on its machine', box: 'Container over SSH',
}

/** What a heading over cards out of sight says of them (mockup v7
 *  flagsHtml): how many need you, how many carry an alert, and the worst of
 *  those alerts. */
export interface GroupFlags { need: number; alert: number; worst?: CardState }

type GlyphName = 'here' | 'ssh' | 'link' | 'tmux' | 'unkept' | 'box' | 'play' | 'moon' | 'idle' | 'ended' | 'hg' | 'again' | 'gaveup' | 'off' | 'alert' | 'need' | 'dots' | 'h-shell' | 'h-other' | 'fast' | 'spark' | 'bolt' | 'x' | 'check' | 'lock' | 'saved' | 'pulse'

/** The mockup's marks, one per meaning: no two states share one. */
const GLYPHS: Readonly<Record<GlyphName, { vb: string; body: React.ReactNode }>> = {
  here: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12.5" rx="2.2" /><path d="M8.5 21h7M12 16.5V21" /></g> },
  ssh: { vb: '0 0 24 24', body: <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" d="M3 8h15M14 3.5 18.5 8 14 12.5M21 16H6M10 11.5 5.5 16l4.5 4.5" /> },
  link: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></g> },
  tmux: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M12 4v16M12 12h9" /></g> },
  unkept: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 6.2 15 4.7a4.6 4.6 0 0 1 6.5 6.5L20 12.7M10.5 17.8 9 19.3a4.6 4.6 0 0 1-6.5-6.5L4 11.3" /><path d="M4 3l16 18" /></g> },
  box: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" /><path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" /></g> },
  play: { vb: '7 4 13 16', body: <path fill="currentColor" d="M8 5v14l11-7z" /> },
  moon: { vb: '0 0 24 24', body: <path fill="currentColor" d="M20.6 14.2A8.8 8.8 0 0 1 9.8 3.4a8.8 8.8 0 1 0 10.8 10.8Z" /> },
  idle: { vb: '0 0 24 24', body: <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="2.6" /> },
  ended: { vb: '0 0 24 24', body: <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" fill="currentColor" /> },
  hg: { vb: '0 0 24 24', body: <path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M6 2h12M6 22h12M8 2c0 4 4 6 4 8s-4 4-4 8M16 2c0 4-4 6-4 8s4 4 4 8" /> },
  again: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 11a8 8 0 0 0-14.4-4.3M4 13a8 8 0 0 0 14.4 4.3" /><path d="M5 2.5v4.5h4.5M19 21.5V17h-4.5" /></g> },
  gaveup: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M6.2 17.8 17.8 6.2" /></g> },
  off: { vb: '0 0 24 24', body: <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" d="M1.5 12h5M17.5 12h5M9 9l6 6M15 9l-6 6" /> },
  alert: { vb: '0 0 24 24', body: <><line x1="12" y1="4.5" x2="12" y2="13.5" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" /><circle cx="12" cy="19.2" r="1.8" fill="currentColor" /></> },
  /* 2.1.3-beta.33 (lane V1): the grey dots of a card whose session is not
     there yet (the "Notices and dialogs" mockup v1's v7-nd-i-dots). */
  dots: { vb: '0 0 24 24', body: <g fill="currentColor"><circle cx="4.5" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="19.5" cy="12" r="2.4" /></g> },
  need: { vb: '0 0 24 24', body: <><path fill="currentColor" d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5c0 5.2-1.6 7-2.6 8.1-.5.6-.1 1.4.7 1.4h16.8c.8 0 1.2-.8.7-1.4-1-1.1-2.6-2.9-2.6-8.1A6.5 6.5 0 0 0 12 2.5Z" /><path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" d="M9.8 21.4a2.6 2.6 0 0 0 4.4 0" /></> },
  'h-shell': { vb: '0 0 24 24', body: <><polyline points="4 6 10 12 4 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /><rect x="12.5" y="14.5" width="8" height="4" rx="1" fill="currentColor" /></> },
  'h-other': { vb: '0 0 24 24', body: <><path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" d="M12 2.5 20.2 7.25v9.5L12 21.5l-8.2-4.75v-9.5z" /><circle cx="12" cy="12" r="2.8" fill="currentColor" /></> },
  fast: { vb: '0 0 20 20', body: <path fill="currentColor" d="M11.983 1.907a.75.75 0 0 0-1.292-.657l-8.5 9.5A.75.75 0 0 0 2.75 12h6.572l-1.305 6.093a.75.75 0 0 0 1.292.657l8.5-9.5A.75.75 0 0 0 17.25 8h-6.572l1.305-6.093Z" /> },
  spark: { vb: '0 0 24 24', body: <path fill="currentColor" d="M12 1.5l2.6 7.9 7.9 2.6-7.9 2.6-2.6 7.9-2.6-7.9L1.5 12l7.9-2.6z" /> },
  bolt: { vb: '0 0 24 24', body: <path fill="currentColor" d="M13 2L3 14h7l-1 8 11-13h-8z" /> },
  x: { vb: '0 0 24 24', body: <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /> },
  check: { vb: '0 0 24 24', body: <polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /> },
  lock: { vb: '0 0 24 24', body: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></g> },
  saved: { vb: '0 0 24 24', body: <><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></g><g fill="currentColor"><circle cx="9" cy="7" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="8" cy="17" r="1.6" /></g></> },
  pulse: { vb: '0 0 24 24', body: <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2 6 4-14 2 8h6" /> },
}

/** One of the mockup's marks, sized by its class (or by `size`, where a surface gives one). */
export function CardGlyph({ name, className, size }: { name: GlyphName; className?: string; size?: number }) {
  const g = GLYPHS[name]
  return <svg width={size} height={size} viewBox={g.vb} className={className} aria-hidden="true" focusable="false">{g.body}</svg>
}

/**
 * A harness's mark: drawn from its window descriptor's `icon` (a viewBox, a
 * stroke width and paths: data, HarnessIcon), so a harness's logo is the
 * harness's own and no list of harnesses is here. A terminal tab has its own
 * mark; an id with no descriptor, or a descriptor with no icon, draws the
 * neutral one. `size` sets its width and height; with none the page's class
 * sizes it, as for the card's own marks.
 */
export function HarnessGlyph({ harness, size, className }: { harness: Harness; size?: number; className?: string }) {
  if (harness === 'shell') return <CardGlyph name="h-shell" className={className} size={size} />
  const icon = isProviderId(harness) ? tryGetRendererProvider(harness)?.icon : undefined
  if (!icon) return <CardGlyph name="h-other" className={className} size={size} />
  return (
    <svg width={size} height={size} viewBox={icon.viewBox} className={className} fill="none" stroke="currentColor" strokeWidth={icon.strokeWidth} strokeLinecap="round" aria-hidden="true" focusable="false">
      {icon.paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
export type { GlyphName as CardGlyphName }

const CONN_GLYPH: Readonly<Record<CardConn, GlyphName>> = { local: 'here', ssh: 'ssh', helper: 'link', tmux: 'tmux', unkept: 'unkept', box: 'box' }
const STATE_GLYPH: Readonly<Record<CardState, GlyphName>> = {
  working: 'play', sleeping: 'moon', waiting: 'need', idle: 'idle', ended: 'ended',
  error: 'alert', disconnected: 'off', retry: 'hg', gaveup: 'gaveup',
}
/** The test ids today's chips carried, kept on the parts that say the same. */
const CONN_TEST_ID: Readonly<Partial<Record<CardConn, string>>> = { ssh: 'ssh-badge', unkept: 'ssh-badge', helper: 'ssh-persistent-badge', tmux: 'ssh-persistent-badge', box: 'ssh-container-badge' }
const STATE_TEST_ID: Readonly<Partial<Record<CardState, string>>> = { working: 'working-badge', sleeping: 'moon-badge', retry: 'watchdog-badge', gaveup: 'watchdog-badge' }

/**
 * A connection's mark, as the card's state pill wears it: this computer's mark,
 * or the connection's mark and SSH. One part for the card and for the Partner
 * menu beside a place (Command buttons v1), so the two cannot drift.
 */
export function CardConnMark({ conn, testId }: { conn: CardConn; testId?: string }) {
  return (
    <span className="st-conn" data-testid={testId}>
      <CardGlyph name={CONN_GLYPH[conn]} className={conn === 'local' ? 'st-ico-here' : 'st-ico-link'} />
      {conn !== 'local' && conn !== 'box' && <span className="st-word">SSH</span>}
    </span>
  )
}

/** What the card's state pill says to a reader: where it runs, then its state. */
export function cardStateLabel(conn: CardConn, state: CardState, time?: string, container?: string): string {
  const where = CARD_CONN_SAY[conn] + (conn === 'box' && container ? `: ${container}` : '')
  const when = time ? (state === 'retry' ? ` in ${time}` : ` ${time}`) : ''
  return `${where}, ${CARD_STATE_SAY[state]}${when}`
}

/**
 * The card's top-right pill: where the session runs and its state, as marks
 * and no words (mockup v7 R.pillHtml). One capsule cut by a hairline. The
 * connection mark takes the state's colour with it; needs you is the one
 * solid mark, and it beats (an asking signal, as the tab's mark does:
 * styles.css .tab-toast-beat). A time is a number: asleep for, or the
 * Watchdog's retry in. Working and asleep come and go often, so each eases
 * in and out through its presence slot (FadeSlot), as the chips did; nothing
 * loops (#555).
 *
 * 2.1.3-beta.44 (the approved "card count" drawing v1): how many things the
 * session runs (`run`) stands after the play mark while it works, and in a
 * quiet grey part before the bell while it needs you; no other state says
 * one. A rest of the pointer on it says what runs, in one hover of the app's
 * own: the part has an empty title, so the pill's does not show too.
 */
export function CardStatePill({ conn, state, time, container, agent, link, run: runs }: { conn: CardConn; state: CardState; time?: string; container?: string; agent?: string; link?: TabLinkState; run?: CardRun }) {
  // 2.1.3-beta.33 (lane V1; the approved "Notices and dialogs" mockup v1, its
  // re-attaching): while the session is not there yet (re-attaching or
  // restarting: stores/tabLinkStore.ts) the state is the grey dots, said
  // only to a reader and on a rest of the pointer; a link that is off is the
  // disconnected mark. Attached, its own state fades back in, no pulse.
  const linking = link === 'attaching' || link === 'restarting'
  const shown: CardState = link === 'off' ? 'disconnected' : state
  const at = linking || link === 'off' ? undefined : time
  const run = !linking && (shown === 'working' || shown === 'waiting') ? runs : undefined
  const label = linking ? `${CARD_CONN_SAY[conn]}${conn === 'box' && container ? `: ${container}` : ''}, ${linkSay(link)}` : `${cardStateLabel(conn, shown, at, container)}${run ? `, ${run.words}` : ''}`
  // Where the hover stands: under the count, ending where the pill ends.
  const [hover, setHover] = useState<{ top: number; right: number } | null>(null)
  const counting = run !== undefined
  useOnChange(() => { if (!counting) setHover(null) }, [counting])
  const counted = run && {
    'data-testid': 'card-run-count',
    'data-run': run.words,
    title: '',
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      const at = e.currentTarget.getBoundingClientRect()
      const pill = (e.currentTarget.closest('.st-pill') ?? e.currentTarget).getBoundingClientRect()
      setHover({ top: Math.round(at.bottom + 4), right: Math.max(6, Math.round(window.innerWidth - pill.right)) })
    },
    onPointerLeave: () => setHover(null),
  }
  const still = !linking && shown !== 'working' && shown !== 'sleeping'
  // The first still state back from the dots fades in (st-v-in). Only that
  // one (lane V1 review, NIT): a mark that mounts later (working back to idle)
  // draws as a card that never re-attached does. `wasLinking` carries the
  // link's end to the render after it; the fade is kept while that mark stays
  // mounted (its class must not change under a running fade) and let go when
  // the mark leaves.
  const wasLinking = useRef(false)
  const fadeIn = useRef(false)
  if (linking) { wasLinking.current = true; fadeIn.current = false }
  else if (wasLinking.current) { wasLinking.current = false; fadeIn.current = still }
  else if (!still) fadeIn.current = false
  return (
    <span className="st-pill" data-conn={conn} data-state={linking ? 'attaching' : shown} data-link={link} role="img" aria-label={label} title={label} data-testid="card-state-pill">
      <CardConnMark conn={conn} testId={CONN_TEST_ID[conn]} />
      {run && shown === 'waiting' && (
        <span className="st-run" {...counted}>
          <CardGlyph name="play" className="st-ico st-ico-play st-run-i" />
          <span className="st-run-n">{run.n}</span>
        </span>
      )}
      <span className={shown === 'waiting' && !linking ? 'st-mark tab-toast-beat' : 'st-mark'} {...(shown === 'working' ? counted : undefined)}>
        <FadeSlot show={linking}>
          <span className="st-v" data-testid="card-link-dots">
            <CardGlyph name="dots" className="st-ico st-ico-dots" />
          </span>
        </FadeSlot>
        <FadeSlot show={!linking && shown === 'working'}>
          <span className="st-v" data-testid="working-badge" title={run ? undefined : `${agent ?? 'It'} is working`}>
            <CardGlyph name="play" className="st-ico st-ico-play" />
            {run && <span className="st-run-n">{run.n}</span>}
          </span>
        </FadeSlot>
        <FadeSlot show={!linking && shown === 'sleeping'}>
          <span className="st-v" data-testid="moon-badge" title={at ? `Asleep ${at}` : 'Asleep'}>
            <CardGlyph name="moon" className="st-ico" />
            {at && <span className="st-t">{at}</span>}
          </span>
        </FadeSlot>
        {still && (
          <span className={fadeIn.current ? 'st-v st-v-in' : 'st-v'} data-testid={STATE_TEST_ID[shown]}>
            <CardGlyph name={STATE_GLYPH[shown]} className="st-ico" />
            {at && <span className="st-t">{at}</span>}
          </span>
        )}
      </span>
      {hover && run && createPortal(
        <PortalOnScreen>
          <div className="st-hov" role="tooltip" style={hover}>{run.words}</div>
        </PortalOnScreen>,
        document.body,
      )}
    </span>
  )
}

/** Each alert's mark, as its card and its tab wear it. */
const ALERT_GLYPH: Readonly<Partial<Record<CardState, GlyphName>>> = { error: 'alert', gaveup: 'gaveup', disconnected: 'off', retry: 'hg' }

/**
 * Beside a closed heading, what its cards out of sight say (mockup v7
 * flagsHtml): how many need you, in amber, beating as the card's own mark
 * does (an asking signal: .tab-toast-beat), and how many carry an alert, in
 * the worst one's mark and colour. Nothing when none does.
 */
export function GroupFlagMarks({ need, alert, worst }: GroupFlags) {
  if (!need && !(alert && worst)) return null
  const needSay = `${need} ${need === 1 ? 'needs you' : 'need you'}`
  const alertSay = worst ? `${alert} ${alert === 1 ? 'alert' : 'alerts'}, ${CARD_STATE_SAY[worst]}` : ''
  const count = (n: number): string => (n > 99 ? '99+' : String(n))
  return (
    <span className="grp-flags" data-testid="group-flags">
      {need > 0 && (
        <span className="flag flag--need tab-toast-beat" role="img" aria-label={needSay} title={needSay} data-testid="group-flag-need">
          <CardGlyph name="need" /><b>{count(need)}</b>
        </span>
      )}
      {alert > 0 && worst && (
        <span className="flag flag--alert" data-alert={worst} role="img" aria-label={alertSay} title={alertSay} data-testid="group-flag-alert">
          <CardGlyph name={ALERT_GLYPH[worst] ?? 'alert'} /><b>{count(alert)}</b>
        </span>
      )}
    </span>
  )
}

/** A session's harness, for its pill's colour and logo. */
export type Harness = string
const HARNESS_NAME: Readonly<Record<string, string>> = { claude: 'Claude', codex: 'Codex', shell: 'Terminal' }
export function harnessName(harness: Harness): string { return Object.hasOwn(HARNESS_NAME, harness) ? HARNESS_NAME[harness] : unknownAssistantName(harness) }
/** The harness an entry's mark is drawn for: a terminal's, else the assistant it names (a Claude one when it names none). One this version does
 *  not have keeps its own id, so it is drawn with the neutral mark and never as another assistant. */
export function entryHarness(entry: { provider?: string; shellOnly?: boolean }): Harness { return entry.shellOnly ? 'shell' : entry.provider || DEFAULT_PROVIDER_ID }

export interface HarnessPillProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** The harness: its logo, and its colour through `data-harness`. */
  harness: Harness
  /** Its name as a screen reader and the hover say it. Not with `decorative`. */
  label?: string
  /** Beside its own name: a picture only, hidden from a screen reader. */
  decorative?: boolean
  /** The logo alone, in an 18px round pill. */
  mark?: boolean
  /** The logo's own class (the card's pill dims its logo for a quiet card). */
  logoClassName?: string
  logoTestId?: string
  pillRef?: React.Ref<HTMLSpanElement>
  /** What follows the logo: the model and the effort, in the card's pill. */
  children?: React.ReactNode
}

/**
 * The harness pill, the one every page draws (the owner's Services R1 rule:
 * flat and dark, the harness's LOGO itself in its colour, no gradient, no
 * ring). Where it is drawn is a prop and not a copy:
 *
 * - the Add panel, the Accounts page's harness chips and the Machines bar draw
 *   the mark: the logo alone in an 18px round pill (`mark`), named for a
 *   screen reader and the hover, or, beside its own name, a picture only
 *   (`decorative`);
 * - the Accounts cards draw it named (`decorative`, with the assistant's
 *   one-word name as its child, the `hpill--named` class: accounts/AccountCard.tsx
 *   AccountHarnessPill), still 18px tall;
 * - the session card draws the pill it grows its model and effort from
 *   (`CardHarnessPill`): its class, its logo's class and the parts after the
 *   logo come in as props, and it keeps its own fit steps.
 *
 * A harness's colour is decided in one place, the stylesheet's `[data-harness]`
 * rules: this sets the attribute and `.hpill` does the rest.
 */
export function HarnessPill({ harness, label, decorative = false, mark = false, className, logoClassName, logoTestId, pillRef, children, ...rest }: HarnessPillProps) {
  const named = decorative || !label ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': label, title: label }
  return (
    <span
      ref={pillRef}
      {...named}
      {...rest}
      className={['hpill', mark ? 'hpill--mark' : '', className ?? ''].filter(Boolean).join(' ')}
      data-harness={harness}
    >
      <span className={logoClassName ?? 'hpill-logo'} data-testid={logoTestId}><HarnessGlyph harness={harness} /></span>
      {children}
    </span>
  )
}

/** A model's name, cut where its words can give way: its first word, then
 *  the rest (" 5.5", " 5 (1M context)"). A name of one word is all short. */
export function splitModel(model: string): { short: string; tail: string } {
  const at = model.indexOf(' ')
  return at > 0 ? { short: model.slice(0, at), tail: model.slice(at) } : { short: model, tail: '' }
}

/** How much of the harness pill is shown: everything, the effort gone, the
 *  rest of the model gone too, or the logo alone. */
export type HarnessFit = 'full' | 'e0' | 'm1' | 'logo'

/** What the harness pill is measured from, in pixels: the card's row, the
 *  account beside the pill (its name, with its dot), and each word. */
export interface HarnessFitInput { row: number; side: number; short: number; tail: number; effort: number; fast: boolean }

/** How much of the row the account keeps before the pill gives anything up. */
export const ACCOUNT_KEEP = 0.4

/**
 * The room the pill has and what of it fits (mockup v7 fitFor). The account
 * keeps up to 40% of the row and gives the rest way first, its name cut with
 * an ellipsis; the pill has the rest. v7 let the account keep 62%, and at the
 * app's default width (256) that cost the shown card its effort (review
 * finding 8). It keeps every word that fits there and lets go of the effort,
 * then the rest of the model, then the model, by what it holds and not by how
 * wide the card is. A short name that is all there is is cut with an ellipsis
 * rather than lost while the room is 64 px or more.
 */
export function harnessFit(i: HarnessFitInput): { fit: HarnessFit; room: number } {
  const room = Math.max(24, Math.floor(i.row - 6 - Math.min(i.side, i.row * ACCOUNT_KEEP)))
  const eff = i.effort ? 5 + i.effort : 0
  const base = 26 + (i.fast ? 13 : 0) + (i.short ? 6 + i.short : 0)
  const fit: HarnessFit = !i.short || base + i.tail + eff <= room ? 'full'
    : base + i.tail <= room ? 'e0'
    : base <= room || room >= 64 ? 'm1'
    : 'logo'
  return { fit, room }
}

/** The effort levels the pill colours, each its own. */
// CXF38 (2.1.3-beta.38): and "persistent", a level Codex 0.177.4 draws.
const EFFORT_LEVELS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode', 'ultra', 'persistent'])

/**
 * The card's bottom-right pill: the harness's logo, the model, the effort.
 * One flat dark capsule with nothing inside it, no parts and no hairlines
 * (Services R1: the logo carries the harness colour, the model is neutral
 * text, the effort is in its level's colour). It gives up the effort, then the
 * rest of the model, then the model, and stays a pill with the logo alone.
 * A session with no model known yet shows its logo alone.
 */
export function CardHarnessPill({ harness, model, effort, fast, fit = 'full', room, snap, pillRef }: {
  harness: Harness
  model?: string
  effort?: string
  fast?: boolean
  fit?: HarnessFit
  room?: number
  /** The first measure: drawn as it fits, with no transition. */
  snap?: boolean
  pillRef?: React.Ref<HTMLSpanElement>
}) {
  const name = harnessName(harness)
  const level = effort && EFFORT_LEVELS.has(effort) ? effort : undefined
  const said = name + (model ? `, ${model}${level ? `, effort ${level}` : ''}` : '')
  const parts = model ? splitModel(model) : null
  const spark = level === 'ultracode' || level === 'ultra'
  return (
    <HarnessPill
      pillRef={pillRef}
      harness={harness}
      label={said}
      className="hp"
      logoClassName="hp-logo"
      logoTestId={`type-badge-${harness}`}
      data-fit={model ? fit : undefined}
      data-bare={model ? undefined : ''}
      data-fast={fast && model ? '' : undefined}
      data-snap={snap ? '' : undefined}
      style={room ? ({ ['--hp-room' as string]: `${room}px` } as React.CSSProperties) : undefined}
      data-testid="harness-pill"
    >
      {parts && (
        <span className="hp-model" data-testid="harness-model">
          <span className="hp-in">
            <span className="hp-short">{parts.short}</span>
            {parts.tail && <span className="hp-tail"><span>{parts.tail}</span></span>}
          </span>
        </span>
      )}
      {parts && level && (
        <span className="hp-effort" data-level={level} data-testid="effort-pill">
          {fast && <span className="hp-fast" data-testid="fast-bolt"><CardGlyph name="fast" /></span>}
          <span className="hp-eg"><span className="hp-ew">{spark && <CardGlyph name="spark" className="hp-spark" />}{level}</span></span>
        </span>
      )}
      {parts && !level && fast && (
        <span className="hp-effort" data-testid="fast-bolt-only"><span className="hp-fast" data-testid="fast-bolt"><CardGlyph name="fast" /></span></span>
      )}
    </HarnessPill>
  )
}

/**
 * Measures a card's harness pill against its row and sets what fits, again
 * whenever the card changes size (mockup v7 fitCard). The first measure is
 * taken before the card is painted (a layout effect), so it is drawn as it
 * fits from its first frame, with no transition (`data-snap`). With no
 * ResizeObserver (a test with no layout) the pill shows everything.
 */
export function useHarnessFit(rowRef: React.RefObject<HTMLElement | null>, pillRef: React.RefObject<HTMLElement | null>, side: { selector: string; extra: number }, deps: readonly unknown[]): { fit: HarnessFit; room?: number; snap: boolean } {
  // Snapped (no transition) until two frames after its first measure.
  const [state, setState] = useState<{ fit: HarnessFit; room?: number; snap: boolean }>({ fit: 'full', snap: true })
  useLayoutEffect(() => {
    const row = rowRef.current
    const pill = pillRef.current
    if (!row || !pill || typeof ResizeObserver === 'undefined') return
    const width = (sel: string, root: Element = pill): number => (root.querySelector(sel) as HTMLElement | null)?.scrollWidth ?? 0
    const measure = (): void => {
      const sideEl = row.querySelector(side.selector) as HTMLElement | null
      const sideWidth = sideEl && sideEl.offsetParent !== null ? sideEl.scrollWidth + side.extra : 0
      const next = harnessFit({
        row: row.clientWidth,
        side: sideWidth,
        short: width('.hp-short'),
        // The compact card's narrow rule hides the tail (styles.css sets
        // --hp-tail-gone with it): the effort is not given up for words that
        // are not drawn.
        tail: getComputedStyle(pill).getPropertyValue('--hp-tail-gone').trim() === '1' ? 0 : width('.hp-tail > span'),
        effort: width('.hp-ew'),
        fast: pill.hasAttribute('data-fast'),
      })
      setState((prev) => (prev.fit === next.fit && prev.room === next.room ? prev : { ...next, snap: prev.snap }))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(row)
    measure()
    // The first measure is not a change: it is drawn as it fits, and only
    // the changes after it ease.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setState((prev) => (prev.snap ? { ...prev, snap: false } : prev))) })
    return () => { ro.disconnect(); cancelAnimationFrame(frame) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

/** A time since `sinceMs`, in whole minutes, then hours ("8m", "2h"), kept
 *  current every 30 s while it is shown (the moon's own clock: the store only
 *  changes on a flip, not each minute). */
export function useSinceLabel(sinceMs: number | null | undefined): string | undefined {
  const [, tick] = useState(0)
  const on = sinceMs != null
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(id)
  }, [on])
  if (sinceMs == null) return undefined
  const mins = Math.max(1, Math.floor((Date.now() - sinceMs) / 60_000))
  return mins >= 60 ? `${Math.floor(mins / 60)}h` : `${mins}m`
}

/** How long until the Watchdog's retry ("42s", "3m"), kept current each
 *  second while it waits (the store changes only when its state does). */
export function useWatchdogLeft(watchdog: { status: string; waitUntil: number | null; gaveUp: boolean } | undefined): string | undefined {
  const [, tick] = useState(0)
  const waiting = !!watchdog && !watchdog.gaveUp && watchdog.status !== 'monitoring'
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [waiting])
  if (!waiting || watchdog?.waitUntil == null) return undefined
  return formatWatchdogCountdown(Math.round((watchdog.waitUntil - Date.now()) / 1000))
}

/** A colour as the channels the sidebar's lights are drawn from ("r g b"),
 *  so a stylesheet can lay it at any strength: rgb(var(--sc) / .2). A colour
 *  it cannot read is the mockup's default session colour. */
export function rgbChannels(hex: string): string {
  const h = hex.trim().replace(/^#/, '')
  const full = h.length === 3 || h.length === 4 ? h.slice(0, 3).split('').map((x) => x + x).join('') : h.slice(0, 6)
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '154 140 240'
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(' ')
}
