import React from 'react'
import type { CustomCommand, CommandSection } from '../../stores/commandStore'
import type { SessionCapabilities } from '../../lib/session-capabilities'
import { CommandIcon } from '../command-icons'
import { DEFAULT_COMMAND_COLOR } from '../../lib/command-swatches'
import { chipHover, clusterTitle, effectiveKind, isShellCluster, type ClusterKind } from './layout'
import { isBroadcastButton, savedBroadcastSide, broadcastPillLabel } from '../../lib/commandBroadcast'
import { chipShowsHere, PLACE_WORDS } from '../../lib/command-place'
import { CardGlyph } from '../sidebar/Badges'
import type { CommandBand } from '../../lib/command-bands'
import { commandHoldsSecret } from '../../../shared/command-secret'

/** The neutral chip every Core tool and user button shares (D1, D4). */
export const CHIP_CLASS = 'flex items-center gap-1.5 px-2 h-7 text-xs rounded-md border whitespace-nowrap shrink-0 transition-colors duration-150 focus-ring'
export const CHIP_STYLE: React.CSSProperties = { background: 'var(--surface-raised)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }

/** The bar's Compact view (2.1.3-beta.37, lane CBC): Announce and every
 *  command button one square, 28 by 28, the symbol centred; `relative` for
 *  the corner marks, which take no room. Off, both keep CHIP_CLASS. */
export const SQUARE_CHIP_CLASS = 'relative flex items-center justify-center w-7 h-7 text-xs rounded-md border shrink-0 transition-colors duration-150 focus-ring'

/** #464 → #569: a toggle label whose button must not JUMP size on click.
 *  The first cut reserved the width of the widest state, which fixed the jump
 *  but left permanent dead space beside the narrower label (owner, rc.10).
 *  Now the label animates: a fixed-position measurer (outside the clamped box,
 *  so ancestor width cannot cap the measurement) reads the current text's
 *  preferred width and the visible box transitions to it, so neighbouring
 *  buttons shift over smoothly instead of reflowing instantly or hoarding
 *  space. The old `states` prop is GONE — nothing reserves width any more, and
 *  a kept-but-ignored prop reads as load-bearing to the next editor
 *  (code-quality review, 2026-08-30).
 *  In environments with no real layout (jsdom), measurement reads 0 and the
 *  label falls back to natural sizing — tests see unclamped text. */
export function ReservedLabel({ current }: { current: React.ReactNode }) {
  const measureRef = React.useRef<HTMLSpanElement>(null)
  const [width, setWidth] = React.useState<number | null>(null)
  // Runs every render: the label text is tiny and one getBoundingClientRect is
  // cheap; the 0.5px threshold makes the setState a bail-out on steady state.
  React.useLayoutEffect(() => {
    const el = measureRef.current
    if (!el) return
    const w = el.getBoundingClientRect().width
    if (w > 0) setWidth((prev) => (prev !== null && Math.abs(prev - w) < 0.5 ? prev : w))
    else setWidth(null)
  })
  return (
    <span className="inline-flex">
      {/* Measurer: fixed + offscreen so no ancestor width can clamp it, while
          still inheriting the button's font (weight included). */}
      <span
        ref={measureRef}
        aria-hidden
        className="invisible whitespace-nowrap"
        style={{ position: 'fixed', left: -9999, top: 0 }}
      >
        {current}
      </span>
      <span
        className="inline-block overflow-hidden"
        style={width === null ? undefined : { width, transition: 'width 150ms ease' }}
      >
        <span className="whitespace-nowrap block" data-testid="reserved-label-current">{current}</span>
      </span>
    </span>
  )
}

// Stroked marks, the same family as the Core tool glyphs. No harness has a
// mark of its own here (2.1.3-beta.31): a prompt is the
// same prompt in every agent, so the bar singles none out.
const Paths = {
  shell: 'M4 17l6-6-6-6M12 19h8',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  lock: 'M4 11h16v10H4zM8 11V7a4 4 0 0 1 8 0v4',
  pin: 'M12 17v5M5 8l7-5 7 5v9H5z',
  browser: 'M2 4h20v16H2zM2 8h20',
  // A point with a wave either side: one press, many sessions (#399).
  broadcast: 'M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14',
  // A megaphone: Announce.
  announce: 'M3 11l18-5v12L3 14zM11.6 16.8a3 3 0 1 1-5.8-1.6',
} as const

function Mark({ d, size = 11, className, style }: { d: string; size?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} style={style} aria-hidden>
      <path d={d} />
    </svg>
  )
}

/** A Compact chip's This computer mark: its bottom right corner, out of flow. */
const CORNER_HERE: React.CSSProperties = { position: 'absolute', right: 1, bottom: 1, width: 8, height: 8, marginLeft: 0 }

/** Command buttons v1 (approved 2026-12-11; ADR-040, PR 2): the one new mark
 *  on the row. A button that runs on this computer, on a tab whose session
 *  runs on another machine, ends in the sidebar's own this-computer mark,
 *  10 px and muted (styles.css .cb-here). Its name is This computer. */
export function HereMark({ uxId, gone = false, corner = false }: {
  uxId?: string; gone?: boolean
  /** Compact (2.1.3-beta.37): the mark sits in the square's bottom right
   *  corner, 8 px, and takes no room. */
  corner?: boolean
}) {
  return (
    <span className="cb-here" role={gone ? undefined : 'img'} aria-label={gone ? undefined : PLACE_WORDS.thisComputer} aria-hidden={gone || undefined} data-gone={gone ? '' : undefined} data-ux-id={uxId} data-testid="command-here-mark" style={corner ? CORNER_HERE : undefined} data-corner={corner ? 'bottom-right' : undefined}>
      <CardGlyph name="here" />
    </span>
  )
}

/**
 * #399: the pill on a button that sends to every open session, or the
 * sessions picked (a press asks, #413). The owner
 * asked for "a pill on the button to differenttae ... somehting subtle": a
 * small rounded tag in the bar's muted surface and text tones, a broadcast
 * mark and a tiny "all". The tooltip and the screen reader say what it means.
 * 2.1.3-beta.42 (#819): a button saved for one side says "local" or "remote",
 * so the pill never says all of a button that does not go to all.
 */
export function BroadcastPill({ cmd, className }: { cmd: Parameters<typeof savedBroadcastSide>[0]; className?: string }) {
  const side = savedBroadcastSide(cmd)
  const label = broadcastPillLabel(side)
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center gap-[2px] rounded-full px-1 h-3 text-[8px] font-semibold leading-none border shrink-0 ${className ?? ''}`}
      style={{ background: 'var(--surface-overlay)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      data-testid="command-broadcast-pill"
    >
      <Mark d={Paths.broadcast} size={8} />
      {side}
    </span>
  )
}

/** The muted mark that opens a shell cluster inside a band (D4). Since
 *  2.1.3-beta.31 only a shell cluster has
 *  one: the agent's prompts and the pages open with nothing, so this draws
 *  nothing for them, on the bar and in the "N more" list alike. Command
 *  buttons v1 (ADR-040, PR 2): the partner's is ONE mark named Partner
 *  terminal, which the session's machine's and this computer's buttons share,
 *  in one cluster; each button that runs on this computer carries its own
 *  mark (HereMark). No machine badge beside it. `band` names it for the
 *  approved design (cb-shell-mark-global, cb-shell-mark-session). */
export function TargetMark({ kind, band }: { kind: ClusterKind; band?: CommandBand }) {
  if (!isShellCluster(kind)) return null
  const name = clusterTitle(kind)
  return (
    <span
      className="relative inline-flex items-center justify-center w-4 h-4 shrink-0"
      style={{ color: 'var(--text-muted)' }}
      role="img"
      title={name}
      aria-label={name}
      data-testid={`command-cluster-${kind}`}
      data-ux-id={band && kind === 'partner' ? `cb-shell-mark-${band === 'global' ? 'global' : 'session'}` : undefined}
    >
      <Mark d={Paths.shell} />
    </span>
  )
}

/** What Announce says on hover: the words follow the Prompt buttons setting,
 *  so with "Type it only" it does not promise a send. */
export function announceTitle(typeOnly: boolean): string {
  return typeOnly
    ? 'Announce — write a message and type it into every open session, or the ones you pick'
    : 'Announce — write a message and send it to every open session, or the ones you pick'
}

/**
 * 2.1.3-beta.31, change 1: Announce, the first child of
 * the Global band on every bar but Ask Conductor's. A megaphone and nothing
 * else, the chip's size and corner, drawn in the accent (outline, mark and a
 * faint wash) so it stands a little apart from the neutral chips, and a
 * stronger wash while its box is open. Not a saved command: no id in the
 * store, so it is never dragged, never folded into "N more" (the fold reads
 * only chips with a command id), never listed in Manage commands, and it has
 * no edit or delete menu (a right-click on it does nothing). Fix round 1:
 * the band's one tab stop, and the first stop of its arrow keys (the bar
 * hands `onKeyDown`).
 */
export function AnnounceButton({ open, typeOnly, onPress, onKeyDown, compact = false }: {
  /** Its compose box is open. */
  open: boolean
  /** Prompt buttons are set to "Type it only". */
  typeOnly: boolean
  onPress: (anchor: DOMRect) => void
  /** The band's arrow keys (ArrowRight and End to its buttons). */
  onKeyDown?: (e: React.KeyboardEvent) => void
  /** The bar's Compact view (2.1.3-beta.37): the square every button is
   *  then, in the same accent. */
  compact?: boolean
}) {
  return (
    <button
      type="button"
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={compact ? SQUARE_CHIP_CLASS : CHIP_CLASS}
      style={{
        color: 'var(--brand)',
        borderColor: 'var(--brand)',
        background: open ? 'color-mix(in srgb, var(--brand) 24%, transparent)' : 'color-mix(in srgb, var(--brand) 10%, transparent)',
      }}
      onMouseEnter={(e) => { if (!open) e.currentTarget.style.background = 'color-mix(in srgb, var(--brand) 18%, transparent)' }}
      onMouseLeave={(e) => { if (!open) e.currentTarget.style.background = 'color-mix(in srgb, var(--brand) 10%, transparent)' }}
      onClick={(e) => { e.currentTarget.blur(); onPress(e.currentTarget.getBoundingClientRect()) }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
      aria-label="Announce"
      aria-haspopup="dialog"
      aria-expanded={open}
      title={announceTitle(typeOnly)}
      data-testid="command-announce"
    >
      <Mark d={Paths.announce} size={13} />
    </button>
  )
}

/** A user section drawn INSIDE a band: a coloured label before its chips (D9). */
export function SectionLabel({ section, onContextMenu, onClick, draggable, onDragStart, onDragOver, onDrop, onDragEnd, isDropTarget }: {
  section: CommandSection
  onContextMenu: (e: React.MouseEvent) => void
  onClick?: () => void
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  isDropTarget?: boolean
}) {
  return (
    <button
      type="button"
      className={`shrink-0 flex items-center h-4 pl-1.5 pr-1 ml-0.5 text-[9.5px] font-semibold uppercase tracking-[.08em] rounded border-l cursor-grab focus-ring ${isDropTarget ? 'ring-1 ring-[var(--brand)]' : ''}`}
      style={{ color: section.color || 'var(--text-secondary)', borderColor: 'var(--border-strong)' }}
      title={`${section.name} — section. Right-click to rename, recolour, collapse or move; drag to reorder`}
      onContextMenu={onContextMenu}
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      data-testid="command-section-label"
      data-section-id={section.id}
    >
      {section.name}
    </button>
  )
}

export interface CommandChipProps {
  cmd: CustomCommand
  caps: SessionCapabilities
  sectionName?: string
  onClick: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  // drag
  draggable?: boolean
  isDragging?: boolean
  isDropTarget?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  // keyboard (roving tabindex)
  tabIndex?: number
  onKeyDown?: (e: React.KeyboardEvent) => void
  buttonRef?: (el: HTMLButtonElement | null) => void
  /** The dialog's preview (Command buttons v1): a chip that is not pressed,
   *  dragged or hovered, drawn with `className`; `emptyLabel`: the label is
   *  the muted stand-in (Button) while none is typed. */
  preview?: { className?: string; uxId?: string; emptyLabel?: boolean }
  /** The bar's Compact view (2.1.3-beta.37, lane CBC): the symbol alone in
   *  the square Announce is, the name its aria-label and its hover, and the
   *  corner marks (CornerMarks). Not for the preview. */
  compact?: boolean
}

/** A chip's ux id in the approved design: cb-chip-<label>. */
const uxSlug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'button'

/**
 * The right-edge marks of a user button, the same on the bar and in the
 * dialog's preview (D12): the "all" pill, lock, browser, chevron (it has
 * arguments), pin, and the amber review dot. The this-computer mark comes
 * after them, drawn by each caller (the preview keeps it mounted to fade).
 */
function ChipMarks({ cmd }: { cmd: CustomCommand }) {
  const hasArgs = !!(cmd.defaultArgs?.length || cmd.lastCustomArgs?.length)
  return (
    <>
      {isBroadcastButton(cmd) && <BroadcastPill cmd={cmd} />}
      {commandHoldsSecret(cmd) && <Mark d={Paths.lock} size={9} style={{ color: 'var(--color-yellow)' }} />}
      {cmd.webView?.enabled && <Mark d={Paths.browser} size={9} style={{ color: 'var(--color-blue)' }} />}
      {hasArgs && (
        <svg width="7" height="7" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" className="shrink-0 opacity-50" style={{ color: 'var(--text-muted)' }} aria-hidden data-testid="command-args-mark">
          <path d="M2 3.5l3 3 3-3" />
        </svg>
      )}
      {cmd.pinned && <Mark d={Paths.pin} size={9} style={{ color: 'var(--text-muted)' }} />}
      {!!cmd.needsReview?.length && (
        <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--status-warning)' }} aria-label="needs review" data-testid="command-review-mark" />
      )}
    </>
  )
}

/**
 * Compact's marks (2.1.3-beta.37, lane CBC): the three a button must not
 * lose with its name, each 8 px in a corner of its square and out of flow,
 * so every square stays the size of Announce: it sends to every open
 * session (top left), it carries a secret (top right, the lock in its
 * yellow), it runs on This computer on a tab whose session runs on another
 * machine (bottom right, the here mark). The rest (browser, arguments, pin,
 * review) are in its menu and its dialog. A button's children are not read
 * to a screen reader, so what the all mark means is said by the chip's hover
 * (compactHover), its description; the mark itself is drawn, not spoken.
 */
function CornerMarks({ cmd, here, hereUxId }: { cmd: CustomCommand; here: boolean; hereUxId: string }) {
  return (
    <>
      {isBroadcastButton(cmd) && (
        <span aria-hidden className="absolute top-px left-px flex" style={{ color: 'var(--text-muted)' }} data-corner="top-left" data-testid="command-corner-all">
          <Mark d={Paths.broadcast} size={8} />
        </span>
      )}
      {commandHoldsSecret(cmd) && (
        <span aria-hidden className="absolute top-px right-px flex" style={{ color: 'var(--color-yellow)' }} data-corner="top-right" data-testid="command-corner-secret">
          <Mark d={Paths.lock} size={8} />
        </span>
      )}
      {here && <HereMark corner uxId={hereUxId} />}
    </>
  )
}

/** A Compact chip's hover: its name, then what its all mark says where it
 *  has one (it sends to every open session), then its place where the chip
 *  shows one (a far tab, chipHover). It is the chip's accessible description
 *  too, so a corner mark never carries a meaning the hover lacks. */
function compactHover(cmd: CustomCommand, caps: SessionCapabilities): string {
  return [cmd.label, isBroadcastButton(cmd) ? broadcastPillLabel(savedBroadcastSide(cmd)) : '', chipHover(cmd, caps)].filter(Boolean).join(' · ')
}

/**
 * A user button: icon + label like the Core tools, the colour in the ICON
 * (glyph or monogram tile) never on the surface, and right-edge marks only
 * -- the "all" pill (a broadcast button, #399, #413), lock (carries a
 * secret), browser (watches a page), chevron (has args), pin (pinned), an
 * amber dot when the upgrade review wants a look (D13), and last (Command
 * buttons v1) the this-computer mark on a button that runs on this computer
 * while its tab's session runs on another machine. Its hover is its place on
 * such a tab and nothing else; no hover on a tab on this computer. In the
 * bar's Compact view (2.1.3-beta.37) it is its symbol alone in a square, its
 * name its aria-label and its hover, its marks in the corners (CornerMarks).
 */
export function CommandChip(p: CommandChipProps) {
  const { cmd, caps } = p
  const color = cmd.color || DEFAULT_COMMAND_COLOR
  const kind = effectiveKind(cmd, caps)
  const here = chipShowsHere(cmd, caps)
  const preview = p.preview
  const compact = !!p.compact
  if (preview) {
    return (
      <span
        className={`${CHIP_CLASS} ${preview.className ?? ''}`}
        style={{ ...CHIP_STYLE, borderColor: 'var(--border-strong)', cursor: 'default' }}
        title={chipHover(cmd, caps)}
        data-testid="command-chip"
        data-command-id={cmd.id}
        data-kind={kind}
        data-ux-id={preview.uxId}
      >
        {kind === 'page' ? <PageGlyph color={color} /> : <CommandIcon icon={cmd.icon} color={color} label={cmd.label} size={13} />}
        <span className="truncate max-w-[150px]" style={preview.emptyLabel ? { color: 'var(--text-muted)' } : undefined} data-empty={preview.emptyLabel ? '' : undefined} data-testid="command-chip-label">{cmd.label}</span>
        <ChipMarks cmd={cmd} />
        <HereMark gone={!here} uxId={preview.uxId ? `${preview.uxId}-mark` : undefined} />
      </span>
    )
  }
  return (
    <button
      type="button"
      ref={p.buttonRef}
      draggable={p.draggable}
      onDragStart={p.onDragStart}
      onDragOver={p.onDragOver}
      onDrop={p.onDrop}
      onDragEnd={p.onDragEnd}
      onClick={p.onClick}
      onContextMenu={p.onContextMenu}
      onKeyDown={p.onKeyDown}
      tabIndex={p.tabIndex}
      className={compact ? SQUARE_CHIP_CLASS : CHIP_CLASS}
      style={{
        ...CHIP_STYLE,
        opacity: p.isDragging ? 0.4 : 1,
        cursor: p.isDragging ? 'grabbing' : 'grab',
        background: p.isDropTarget ? 'var(--surface-overlay)' : 'var(--surface-raised)',
        borderColor: p.isDropTarget ? 'var(--brand)' : 'var(--border-subtle)',
        borderLeftWidth: p.isDropTarget ? 2 : undefined,
      }}
      onMouseEnter={(e) => { if (!p.isDragging) { e.currentTarget.style.background = 'var(--surface-overlay)'; e.currentTarget.style.color = 'var(--text-primary)' } }}
      onMouseLeave={(e) => { if (!p.isDropTarget) { e.currentTarget.style.background = 'var(--surface-raised)'; e.currentTarget.style.color = 'var(--text-secondary)' } }}
      title={compact ? compactHover(cmd, caps) : chipHover(cmd, caps)}
      aria-label={compact ? cmd.label : undefined}
      data-testid="command-chip"
      data-command-id={cmd.id}
      data-kind={kind}
      data-compact={compact ? '' : undefined}
      data-ux-id={`cb-chip-${uxSlug(cmd.label)}`}
    >
      {kind === 'page' ? (
        <PageGlyph color={color} />
      ) : (
        <CommandIcon icon={cmd.icon} color={color} label={cmd.label} size={13} />
      )}
      {compact ? (
        <CornerMarks cmd={cmd} here={here} hereUxId={`cb-mark-this-computer-${uxSlug(cmd.label)}`} />
      ) : (<>
        <span className="truncate max-w-[160px]" data-testid="command-chip-label">{cmd.label}</span>
        <ChipMarks cmd={cmd} />
        {here && <HereMark uxId={`cb-mark-this-computer-${uxSlug(cmd.label)}`} />}
      </>)}
    </button>
  )
}

/** A page button is drawn with a small globe in its colour, so a button that
 *  runs nothing cannot be mistaken for one that does. */
function PageGlyph({ color }: { color: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden data-testid="command-page-glyph">
      <path d={Paths.globe} />
    </svg>
  )
}
