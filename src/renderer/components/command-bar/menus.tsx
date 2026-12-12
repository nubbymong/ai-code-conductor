import React from 'react'
import { useMenuOccludesNativePanes, useOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import type { CustomCommand, CommandSection, CommandBand } from '../../stores/commandStore'
import type { CoreToolId, CommandBarOverflow } from '../../stores/commandBarStore'
import type { SessionCapabilities } from '../../lib/session-capabilities'
import { COMMAND_SWATCHES, swatchesFor, DEFAULT_COMMAND_COLOR } from '../../lib/command-swatches'
import { COMMAND_ICON_KEYS, CommandIcon } from '../command-icons'
import { chipTitle, sendToAllOffer } from './layout'
import { isContextMenuGesture } from '../../lib/pointer'
import { ON_BRAND } from '../ui/Dialog'
import { CardConnMark, type CardConn } from '../sidebar/Badges'

/* ------------------------------------------------------------------------ */
/* Shared menu chrome                                                        */
/* ------------------------------------------------------------------------ */

const MENU_STYLE: React.CSSProperties = { background: 'var(--surface-overlay)', border: '1px solid var(--border-strong)' }

/** The items the arrow keys walk: plain items and the ticked ones (the bar
 *  menu's Compact, 2.1.3-beta.37), not a disabled one. */
const MENU_ITEMS = '[role="menuitem"]:not([aria-disabled="true"]), [role="menuitemcheckbox"]:not([aria-disabled="true"])'

function usePlacement(x: number, y: number, ref: React.RefObject<HTMLDivElement | null>, above = false) {
  const [pos, setPos] = React.useState<{ left: number; top?: number; bottom?: number }>(above ? { left: x, bottom: window.innerHeight - y } : { left: x })
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const viewH = window.innerHeight
    const viewW = window.innerWidth
    const left = Math.max(8, Math.min(x, viewW - rect.width - 8))
    // `above`: its foot at y (a menu that opens up from a tool on the row).
    if (above && y - rect.height >= 8) setPos({ left, bottom: viewH - y })
    else if (y + rect.height > viewH - 8) setPos({ left, bottom: viewH - y })
    else setPos({ left, top: y })
  }, [x, y, ref, above])
  return pos
}

/**
 * One context menu with keyboard support: Escape closes, Up/Down move, Enter
 * activates, Right opens a submenu, Left closes it. Focus returns to the
 * element that opened it (the caller passes `returnFocusTo`).
 */
export function Menu({ x, y, onClose, children, ariaLabel, returnFocusTo, testId, above, minWidth, uxId }: {
  x: number; y: number; onClose: () => void; children: React.ReactNode; ariaLabel: string
  returnFocusTo?: HTMLElement | null; testId?: string
  /** Opens up from `y` (its foot there), where the window has the room. */
  above?: boolean
  /** A wider floor than the menus' own 210 px. */
  minWidth?: number
  uxId?: string
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  useMenuOccludesNativePanes()
  const pos = usePlacement(x, y, ref, above)
  React.useEffect(() => {
    const el = ref.current
    const first = el?.querySelector<HTMLElement>(MENU_ITEMS)
    first?.focus()
    return () => { returnFocusTo?.focus?.() }
  }, [returnFocusTo])
  const onKey = (e: React.KeyboardEvent) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(MENU_ITEMS) ?? [])
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
  }
  return (
    // mousedown (not click): Ctrl+C in the terminal fires click events on
    // backdrops -- the TerminalContextMenu pattern (house rule). A context-menu
    // gesture (right button; Ctrl+click on macOS) is an inert dismiss: ignored
    // here and swallowed on contextmenu (stopPropagation, or the bar's own
    // right-click menu would open), so it never reaches the terminal
    // underneath (which would paste). See lib/pointer.ts.
    <div className="fixed inset-0 z-50" onMouseDown={(e) => { if (!isContextMenuGesture(e)) onClose() }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onClose() }} data-testid="command-bar-menu-backdrop">
      <div
        ref={ref}
        className="fixed rounded-lg shadow-xl py-1 min-w-[210px] text-xs"
        style={{ ...pos, ...MENU_STYLE, ...(minWidth ? { minWidth } : {}) }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        role="menu"
        aria-label={ariaLabel}
        data-testid={testId ?? 'command-bar-menu'}
        data-ux-id={uxId}
      >
        {children}
      </div>
    </div>
  )
}

export function MenuHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="px-3 pt-1.5 pb-2 mb-1" style={{ borderBottom: '1px solid var(--border-strong)' }}>
      <div className="font-semibold truncate max-w-[320px]" style={{ color: 'var(--text-primary)' }} data-testid="menu-title">{title}</div>
      {sub && <div className="text-[11px] mt-0.5 truncate max-w-[320px]" style={{ color: 'var(--text-muted)' }} data-testid="menu-sub">{sub}</div>}
    </div>
  )
}

export function MenuItem({ onClick, children, danger, disabled, hint, icon, testId, submenu, open, end, uxId, checked }: {
  onClick?: () => void; children: React.ReactNode; danger?: boolean; disabled?: boolean; hint?: string
  icon?: React.ReactNode; testId?: string; submenu?: React.ReactNode; open?: boolean
  /** A mark at the row's end, after its hint (the Partner menu's place mark). */
  end?: React.ReactNode
  uxId?: string
  /** A switch: a ticked item (menuitemcheckbox), its tick at the row's end
   *  while it is on (the bar menu's Compact, as the sidebar's Compact view). */
  checked?: boolean
}) {
  const [hover, setHover] = React.useState(false)
  const showSub = !!submenu && (hover || open)
  return (
    <div className="relative" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={checked}
        aria-disabled={disabled || undefined}
        aria-haspopup={submenu ? 'menu' : undefined}
        aria-expanded={submenu ? showSub : undefined}
        disabled={disabled}
        onClick={() => { if (!disabled) { if (submenu) setHover((h) => !h); else onClick?.() } }}
        onKeyDown={(e) => { if (submenu && e.key === 'ArrowRight') { e.preventDefault(); setHover(true) } if (submenu && e.key === 'ArrowLeft') { e.preventDefault(); setHover(false) } }}
        className="w-full text-left px-3 py-1.5 flex items-center gap-2 transition-colors disabled:opacity-50 rounded-sm focus:outline-none"
        style={{ color: danger ? 'var(--status-danger)' : 'var(--text-primary)' }}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-raised)' }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
        onFocus={(e) => { e.currentTarget.style.background = 'var(--surface-raised)' }}
        onBlur={(e) => { e.currentTarget.style.background = 'transparent' }}
        data-testid={testId}
        data-ux-id={uxId}
      >
        {icon && <span className="w-3 h-3 inline-flex items-center justify-center shrink-0" style={{ color: danger ? 'var(--status-danger)' : 'var(--text-muted)' }}>{icon}</span>}
        <span className="flex-1 truncate">{children}</span>
        {hint && <span className="ml-3 text-[10.5px] font-mono shrink-0" style={{ color: danger ? 'var(--status-danger)' : 'var(--text-muted)' }}>{hint}</span>}
        {end}
        {checked !== undefined && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="ml-3 shrink-0" aria-hidden style={{ opacity: checked ? 1 : 0, color: 'var(--accent)' }}>
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
        {submenu && <span className="ml-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>▸</span>}
      </button>
      {showSub && (
        <div className="absolute left-full top-0 ml-0.5 rounded-lg shadow-xl py-1 min-w-[170px] z-10" style={MENU_STYLE} role="menu">
          {submenu}
        </div>
      )}
    </div>
  )
}

export function MenuRule() { return <div className="h-px my-1 mx-2" style={{ background: 'var(--border-strong)' }} /> }
export function MenuFoot({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return <div className="px-3 pt-1 pb-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }} data-testid={testId}>{children}</div>
}

const I = {
  play: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><polygon points="6 3 20 12 6 21 6 3" /></svg>,
  args: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h10M4 18h7" /></svg>,
  edit: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>,
  copy: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>,
  pin: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5M5 8l7-5 7 5v9H5z" /></svg>,
  trash: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>,
  plus: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  lines: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>,
  gear: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>,
  eyeoff: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>,
  arrows: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 7h12M4 7l2-2M4 7l2 2M16 17H4M20 17l-2-2M20 17l-2 2" /></svg>,
  globe: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>,
  lock: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>,
  warn: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>,
  /** The broadcast pill's mark (chips.tsx Paths.broadcast). */
  broadcast: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 12h.01M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" /></svg>,
}
export const MenuIcons = I

/* ------------------------------------------------------------------------ */
/* Icon + colour quick picker (shared with the dialog)                        */
/* ------------------------------------------------------------------------ */

export function IconColourPicker({ icon, color, label, onIcon, onColor, compact, showColours = true }: {
  icon?: string; color: string; label: string
  onIcon: (key: string | undefined) => void; onColor: (hex: string) => void; compact?: boolean
  /** The dialog draws its own Colour field; the right-click picker shows both. */
  showColours?: boolean
}) {
  const keys = compact ? COMMAND_ICON_KEYS.slice(0, 11) : COMMAND_ICON_KEYS
  const [expanded, setExpanded] = React.useState(!compact)
  const shown = expanded ? COMMAND_ICON_KEYS : keys
  return (
    <div className="px-2 py-1.5" data-testid="icon-colour-picker">
      <div className="flex flex-wrap gap-1 mb-2 max-w-[300px]">
        <button
          type="button"
          onClick={() => onIcon(undefined)}
          className={`w-7 h-7 rounded-md border grid place-items-center focus-ring ${!icon ? 'ring-2 ring-[var(--brand)]' : ''}`}
          style={{ background: 'var(--surface-base)', borderColor: 'var(--border-subtle)' }}
          title="No icon — the first letter of the label"
          aria-label="Monogram (no icon)"
          aria-pressed={!icon}
          data-testid="icon-pick-monogram"
        >
          <CommandIcon icon={undefined} color={color} label={label || '?'} size={14} />
        </button>
        {shown.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onIcon(k)}
            className={`w-7 h-7 rounded-md border grid place-items-center focus-ring ${icon === k ? 'ring-2 ring-[var(--brand)]' : ''}`}
            style={{ background: 'var(--surface-base)', borderColor: 'var(--border-subtle)' }}
            title={k}
            aria-label={`Icon ${k}`}
            aria-pressed={icon === k}
            data-testid={`icon-pick-${k}`}
          >
            <CommandIcon icon={k} color={color} label={label} size={14} />
          </button>
        ))}
        {!expanded && (
          <button type="button" onClick={() => setExpanded(true)} className="h-7 px-2 rounded-md border text-[10px] font-semibold focus-ring" style={{ background: 'var(--surface-base)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
            +{COMMAND_ICON_KEYS.length - keys.length} more…
          </button>
        )}
      </div>
      {showColours && <div className="flex flex-wrap gap-1.5" data-testid="colour-picks">
        {swatchesFor(color).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onColor(c)}
            aria-label={`Colour ${c}`}
            aria-pressed={c.toUpperCase() === color.toUpperCase()}
            className={`w-4 h-4 rounded-full border-2 transition-all ${c.toUpperCase() === color.toUpperCase() ? 'scale-110' : 'border-transparent'}`}
            style={{ backgroundColor: c, borderColor: c.toUpperCase() === color.toUpperCase() ? '#fff' : 'transparent' }}
          />
        ))}
      </div>}
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* The menus, one per surface                                                */
/* ------------------------------------------------------------------------ */

export interface UserButtonMenuProps {
  x: number; y: number; cmd: CustomCommand; caps: SessionCapabilities; sections: CommandSection[]
  sectionName?: string; hasConfig: boolean
  onClose: () => void
  onRun: () => void; onRunWithArgs: () => void; onEdit: () => void; onDuplicate: () => void
  onIcon: (key: string | undefined) => void; onColor: (hex: string) => void
  onTogglePin: () => void
  onShowIn: (band: CommandBand) => void
  onMoveToSection: (sectionId: string | undefined) => void
  onMove: (dir: 'left' | 'right' | 'start' | 'end') => void
  onDelete: () => void
  returnFocusTo?: HTMLElement | null
  /** Why the button cannot run in THIS session (D5) -- Run is then disabled here too. */
  cannotRunReason?: string | null
  /** aicc_planning#450: "Send to all sessions…", a one-off broadcast of this
   *  button's prompt through the broadcast chooser. The item shows where
   *  sendToAllOffer offers it, disabled with its reason where it cannot be
   *  chosen; absent, with no item, when the bar has no way to send (no prompt
   *  path in the preload). */
  onSendToAll?: () => void
}

export function UserButtonMenu(p: UserButtonMenuProps) {
  const { cmd } = p
  const isPage = cmd.kind === 'page'
  const hasArgs = !isPage && !!(cmd.defaultArgs?.length || cmd.lastCustomArgs?.length)
  const isGlobal = cmd.scope === 'global'
  const runDisabled = !!p.cannotRunReason
  const sendToAll = p.onSendToAll ? sendToAllOffer(cmd, p.caps) : null
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel={`${cmd.label} menu`} returnFocusTo={p.returnFocusTo} testId="command-menu">
      {/* The header IS the tooltip (D4): title + " — " + sub. Slice the label
          off by length -- a label with its own em-dash must not leak into the sub. */}
      <MenuHeader title={cmd.label} sub={chipTitle(cmd, p.caps, p.sectionName).slice(cmd.label.length + 3)} />
      {cmd.needsReview?.length ? (
        <MenuItem onClick={p.onEdit} icon={I.warn} testId="menu-review">Review this button…<span className="ml-1" style={{ color: 'var(--status-warning)' }}>({cmd.needsReview.length})</span></MenuItem>
      ) : null}
      <MenuItem onClick={p.onRun} icon={I.play} disabled={runDisabled} hint={runDisabled ? "can't run here" : undefined} testId="menu-run">{isPage ? 'Open' : 'Run'}</MenuItem>
      {!isPage && <MenuItem onClick={p.onRunWithArgs} icon={I.args} hint={runDisabled ? "can't run here" : 'Ctrl+click'} disabled={!hasArgs || runDisabled} testId="menu-run-args">Run with arguments…</MenuItem>}
      {runDisabled && <MenuFoot>{p.cannotRunReason}</MenuFoot>}
      {sendToAll && <MenuItem onClick={p.onSendToAll} icon={I.broadcast} disabled={!!sendToAll.blockedBy} hint={sendToAll.blockedBy ? "can't send" : undefined} testId="menu-send-all">Send to all sessions…</MenuItem>}
      {sendToAll?.blockedBy && <MenuFoot testId="menu-send-all-why">{sendToAll.blockedBy}</MenuFoot>}
      <MenuRule />
      <MenuItem onClick={p.onEdit} icon={I.edit} testId="menu-edit">Edit…</MenuItem>
      <MenuItem onClick={p.onDuplicate} icon={I.copy} testId="menu-duplicate">Duplicate</MenuItem>
      <MenuItem icon={I.gear} testId="menu-icon-colour" submenu={
        <IconColourPicker icon={cmd.icon} color={cmd.color || DEFAULT_COMMAND_COLOR} label={cmd.label} onIcon={p.onIcon} onColor={p.onColor} compact />
      }>Icon and colour</MenuItem>
      <MenuItem onClick={p.onTogglePin} icon={I.pin} testId="menu-pin">{cmd.pinned ? 'Unpin from bar' : 'Pin to bar'}</MenuItem>
      <MenuRule />
      <MenuItem icon={I.globe} testId="menu-show-in" hint={isGlobal ? 'Global' : 'Session'} submenu={
        <>
          <MenuItem onClick={() => p.onShowIn('global')} disabled={isGlobal} testId="menu-show-global">{isGlobal ? '● ' : '○ '}Global — every config</MenuItem>
          <MenuItem onClick={() => p.onShowIn('config')} disabled={!isGlobal || !p.hasConfig} testId="menu-show-session">{!isGlobal ? '● ' : '○ '}Session — this config only</MenuItem>
          {!p.hasConfig && <MenuFoot>This session has no saved config.</MenuFoot>}
        </>
      }>Show in</MenuItem>
      <MenuItem icon={I.lines} testId="menu-move-section" submenu={
        <>
          <MenuItem onClick={() => p.onMoveToSection(undefined)} disabled={!cmd.sectionId} testId="menu-section-none">No section</MenuItem>
          {p.sections.map((s) => (
            <MenuItem key={s.id} onClick={() => p.onMoveToSection(s.id)} disabled={cmd.sectionId === s.id} testId={`menu-section-${s.id}`}>
              <span style={{ color: s.color || undefined }}>{s.name}</span>{cmd.sectionId === s.id ? ' · current' : ''}
            </MenuItem>
          ))}
          {p.sections.length === 0 && <MenuFoot>No sections in this band yet — Add ▾ → Add section.</MenuFoot>}
        </>
      }>Move to section</MenuItem>
      <MenuItem icon={I.arrows} testId="menu-move" submenu={
        <>
          <MenuItem onClick={() => p.onMove('left')} hint="Alt+←" testId="menu-move-left">Left</MenuItem>
          <MenuItem onClick={() => p.onMove('right')} hint="Alt+→" testId="menu-move-right">Right</MenuItem>
          <MenuItem onClick={() => p.onMove('start')} testId="menu-move-start">To the start of the band</MenuItem>
          <MenuItem onClick={() => p.onMove('end')} testId="menu-move-end">To the end of the band</MenuItem>
          <MenuFoot>Alt+Shift+←/→ moves it to the other band</MenuFoot>
        </>
      }>Move</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onDelete} icon={I.trash} danger hint={isGlobal ? 'from every config' : undefined} testId="menu-delete">Delete…</MenuItem>
    </Menu>
  )
}

export function CoreToolMenu(p: {
  x: number; y: number; tool: CoreToolId; title: string; sub: string
  ownActions?: Array<{ label: string; onClick: () => void; testId?: string }>
  onHide: (where: 'session' | 'everywhere') => void
  /** Core order is not user-sortable yet; the item appears only when wired. */
  onMove?: (dir: 'left' | 'right') => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel={`${p.title} menu`} returnFocusTo={p.returnFocusTo} testId="core-tool-menu">
      <MenuHeader title={p.title} sub={p.sub} />
      {p.ownActions?.map((a) => <MenuItem key={a.label} onClick={a.onClick} testId={a.testId}>{a.label}</MenuItem>)}
      {p.ownActions?.length ? <MenuRule /> : null}
      <MenuItem icon={I.eyeoff} testId="menu-hide-tool" submenu={
        <>
          <MenuItem onClick={() => p.onHide('session')} testId="menu-hide-session">In this session</MenuItem>
          <MenuItem onClick={() => p.onHide('everywhere')} testId="menu-hide-everywhere">Everywhere</MenuItem>
        </>
      }>Hide this tool</MenuItem>
      {p.onMove && (
        <MenuItem icon={I.arrows} testId="menu-move-tool" submenu={
          <>
            <MenuItem onClick={() => p.onMove!('left')}>Left</MenuItem>
            <MenuItem onClick={() => p.onMove!('right')}>Right</MenuItem>
          </>
        }>Move</MenuItem>
      )}
      <MenuRule />
      <MenuFoot>Hidden tools come back from Settings → Custom Commands</MenuFoot>
    </Menu>
  )
}

/**
 * Command buttons v1 (approved 2026-12-11; ADR-040): the Partner tool's menu on
 * a session that runs on another machine. Two places: the session's machine,
 * by its own name, ending in the mark the sidebar card gives its connection;
 * then This computer, with the card's this-computer mark. A place whose
 * terminal is open says the one word 'open'. Built from the bar's own menu
 * (arrow keys and Escape as it has), opening up from the tool.
 */
export function PartnerMenu(p: {
  x: number; y: number
  /** The session's machine, by its own name. */
  machine: string
  /** Its connection's mark (the card's: sidebar/cardState cardConnOf). */
  machineMark: React.ReactNode
  hereMark: React.ReactNode
  open: { session: boolean; here: boolean }
  onPick: (place: 'session' | 'here') => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  return (
    <Menu x={p.x} y={p.y} above minWidth={220} onClose={p.onClose} ariaLabel="Partner" returnFocusTo={p.returnFocusTo} testId="partner-menu" uxId="cb-partner-menu">
      <MenuItem onClick={() => p.onPick('session')} hint={p.open.session ? 'open' : undefined} end={p.machineMark} testId="partner-menu-machine" uxId="cb-partner-remote">{p.machine}</MenuItem>
      <MenuItem onClick={() => p.onPick('here')} hint={p.open.here ? 'open' : undefined} end={p.hereMark} testId="partner-menu-this-computer" uxId="cb-partner-local">This computer</MenuItem>
    </Menu>
  )
}

/** A place's mark in the Partner menu: the connection part of the sidebar
 *  card's state pill (its this-computer mark, or the connection's mark and
 *  SSH), quiet. Decorative: the row's name says the place. */
export function PlaceMark({ conn }: { conn: CardConn }) {
  return (
    <span className="cb-mi-mark" aria-hidden data-testid={`place-mark-${conn}`}>
      <span className="st-pill" data-conn={conn} data-state="idle">
        <CardConnMark conn={conn} />
      </span>
    </span>
  )
}

export function SectionMenu(p: {
  x: number; y: number; section: CommandSection; count: number; collapsed: boolean; hasConfig: boolean
  onRename: () => void; onColor: (hex: string | undefined) => void; onCollapse: () => void
  onMoveBand: (band: CommandBand) => void; onAddCommand: () => void; onDelete: () => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  const s = p.section
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel={`${s.name} section menu`} returnFocusTo={p.returnFocusTo} testId="section-menu">
      <MenuHeader title={s.name} sub={`section · ${s.scope === 'global' ? 'Global' : 'Session'} · ${p.count} button${p.count === 1 ? '' : 's'}`} />
      <MenuItem onClick={p.onRename} icon={I.edit} testId="menu-section-rename">Rename…</MenuItem>
      <MenuItem icon={I.gear} testId="menu-section-colour" submenu={
        <div className="px-2 py-1.5 flex flex-wrap gap-1.5 max-w-[200px]">
          <button type="button" onClick={() => p.onColor(undefined)} className="w-4 h-4 rounded-full border" style={{ background: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }} title="Default" aria-label="Default colour" />
          {COMMAND_SWATCHES.map((c) => (
            <button key={c} type="button" onClick={() => p.onColor(c)} className={`w-4 h-4 rounded-full border-2 ${c === s.color ? 'scale-110' : 'border-transparent'}`} style={{ backgroundColor: c, borderColor: c === s.color ? '#fff' : 'transparent' }} aria-label={`Colour ${c}`} />
          ))}
        </div>
      }>Colour</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onCollapse} testId="menu-section-collapse">{p.collapsed ? 'Expand' : 'Collapse to a chip'}</MenuItem>
      <MenuItem icon={I.arrows} testId="menu-section-move" submenu={
        <>
          <MenuItem onClick={() => p.onMoveBand('global')} disabled={s.scope === 'global'} testId="menu-section-to-global">To the Global band…</MenuItem>
          <MenuItem onClick={() => p.onMoveBand('config')} disabled={s.scope === 'config' || !p.hasConfig} testId="menu-section-to-session">To the Session band…</MenuItem>
        </>
      }>Move</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onAddCommand} icon={I.plus} testId="menu-section-add">Add command to this section…</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onDelete} icon={I.trash} danger hint={`keeps its ${p.count}`} testId="menu-section-delete">Delete section</MenuItem>
    </Menu>
  )
}

export function BarMenu(p: {
  x: number; y: number; overflow: CommandBarOverflow; hiddenTools: Array<{ tool: CoreToolId; label: string }>
  /** Absent on the slim Ask bar (#465): it renders no bands, so a command
   *  added from here would be created and never appear — a dead end. */
  onAddCommand?: () => void; onAddSection?: () => void; onOverflow: (v: CommandBarOverflow) => void
  /** Compact (2.1.3-beta.37): each button its symbol in a square. Absent on
   *  the slim Ask bar, which draws no command buttons. */
  compact?: boolean; onCompact?: (on: boolean) => void
  onShowTool: (tool: CoreToolId) => void; onManage: () => void; onHideBar: () => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel="Command bar menu" returnFocusTo={p.returnFocusTo} testId="bar-menu">
      {p.onAddCommand && <MenuItem onClick={p.onAddCommand} icon={I.plus} testId="bar-add-command">Add command…</MenuItem>}
      {p.onAddSection && <MenuItem onClick={p.onAddSection} icon={I.lines} testId="bar-add-section">Add section…</MenuItem>}
      {(p.onAddCommand || p.onAddSection) && <MenuRule />}
      <MenuItem onClick={() => p.onOverflow('fold')} testId="bar-overflow-fold">{p.overflow === 'fold' ? '● ' : '○ '}One row — fold the rest</MenuItem>
      <MenuItem onClick={() => p.onOverflow('wrap2')} testId="bar-overflow-wrap2">{p.overflow === 'wrap2' ? '● ' : '○ '}Two rows, then fold</MenuItem>
      {p.onCompact && <MenuItem onClick={() => p.onCompact?.(!p.compact)} checked={!!p.compact} testId="bar-compact">Compact</MenuItem>}
      <MenuItem icon={I.eyeoff} testId="bar-show-hidden" disabled={p.hiddenTools.length === 0} hint={p.hiddenTools.length ? String(p.hiddenTools.length) : 'none'} submenu={
        p.hiddenTools.length ? <>{p.hiddenTools.map((t) => <MenuItem key={t.tool} onClick={() => p.onShowTool(t.tool)} testId={`bar-show-${t.tool}`}>Show {t.label}</MenuItem>)}</> : undefined
      }>Show hidden tools</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onManage} icon={I.gear} testId="bar-manage">Manage commands…</MenuItem>
      <MenuItem onClick={p.onHideBar} icon={I.eyeoff} testId="bar-hide">Hide the command bar</MenuItem>
      <MenuFoot>comes back from Settings → Custom Commands</MenuFoot>
    </Menu>
  )
}

export function BandMenu(p: {
  x: number; y: number; band: CommandBand; configName?: string
  onAddCommand: () => void; onAddSection: () => void; onManage: () => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  const isGlobal = p.band === 'global'
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel={`${isGlobal ? 'Global' : 'Session'} band menu`} returnFocusTo={p.returnFocusTo} testId="band-menu">
      <MenuHeader title={isGlobal ? 'Global' : 'Session'} sub={isGlobal ? 'shows in every config' : `this config only${p.configName ? ` — ${p.configName}` : ''}`} />
      <MenuItem onClick={p.onAddCommand} icon={I.plus} testId="band-add-command">Add command here…</MenuItem>
      <MenuItem onClick={p.onAddSection} icon={I.lines} testId="band-add-section">Add section here…</MenuItem>
      <MenuRule />
      <MenuItem onClick={p.onManage} icon={I.gear}>Manage commands…</MenuItem>
    </Menu>
  )
}

export function AddMenu(p: {
  x: number; y: number; reviewCount: number; notesEnabled: boolean
  onAddCommand: () => void; onAddSection: () => void; onAddNote?: () => void; onReview: () => void; onManage: () => void
  onClose: () => void; returnFocusTo?: HTMLElement | null
}) {
  return (
    <Menu x={p.x} y={p.y} onClose={p.onClose} ariaLabel="Add menu" returnFocusTo={p.returnFocusTo} testId="add-menu">
      <MenuItem onClick={p.onAddCommand} icon={I.plus} testId="add-command">Add command…</MenuItem>
      <MenuItem onClick={p.onAddSection} icon={I.lines} testId="add-section">Add section…</MenuItem>
      {p.notesEnabled && p.onAddNote && <MenuItem onClick={p.onAddNote} icon={I.lock} testId="add-note">Add note…</MenuItem>}
      {p.reviewCount > 0 && (
        <>
          <MenuRule />
          <MenuItem onClick={p.onReview} icon={I.warn} testId="add-review">Review {p.reviewCount} command{p.reviewCount === 1 ? '' : 's'}…</MenuItem>
        </>
      )}
      <MenuRule />
      <MenuItem onClick={p.onManage} icon={I.gear} testId="add-manage">Manage commands…</MenuItem>
    </Menu>
  )
}

/* ------------------------------------------------------------------------ */
/* Confirms (scope change on drop, hide a tool, the broadcast chooser)       */
/* ------------------------------------------------------------------------ */

/** `disabled`: drawn, but not pressable (the broadcast chooser's Send with
 *  nothing ticked, #413). `body`: none draws the title and the buttons only
 *  (the broadcast chooser before its list, 2.1.3-beta.33 lane V1); an
 *  action's `title` is its hover. */
export function ConfirmCard({ title, body, actions, onCancel, testId }: {
  title: string; body?: React.ReactNode
  actions: Array<{ label: string; onClick: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; testId?: string; title?: string }>
  onCancel: () => void; testId?: string
}) {
  // Drawn in its tab (the session area's command bar, Settings' Commands page),
  // which stays mounted while another tab shows. Left open there it cannot be
  // seen, so it hears no Escape: the key belongs to the terminal or page in
  // front, and the confirm must not cancel itself unseen (TabOnScreen).
  const onScreen = useSurfaceOnScreen()
  React.useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel, onScreen])
  // Window-covering confirm with its own backdrop (not DialogOverlay): hold the
  // native panes hidden while mounted, or the browser pane paints over it.
  useOccludesNativePanes()
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid={testId ?? 'command-confirm'}>
      <div className="rounded-xl shadow-2xl w-[440px] max-w-[92vw]" style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }} role="dialog" aria-modal="true" aria-labelledby="cmd-confirm-title">
        <div className="px-4 pt-4 pb-3" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <h3 id="cmd-confirm-title" className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }} data-testid={`${testId ?? 'command-confirm'}-title`}>{title}</h3>
        </div>
        {body != null && body !== false && (
          <div className="px-4 py-3 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }} data-testid={`${testId ?? 'command-confirm'}-body`}>{body}</div>
        )}
        <div className={`px-4 pb-4 flex justify-end gap-2 ${body != null && body !== false ? 'pt-1' : 'pt-3'}`}>
          <button type="button" onClick={onCancel} className="h-7 px-3 rounded-md text-xs" style={{ background: 'var(--surface-overlay)', color: 'var(--text-secondary)' }} data-testid={`${testId ?? 'command-confirm'}-cancel`}>Cancel</button>
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.onClick}
              disabled={a.disabled}
              title={a.title}
              data-testid={a.testId}
              className="h-7 px-3 rounded-md text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              style={a.danger
                ? { background: 'color-mix(in srgb, var(--status-danger) 16%, transparent)', color: 'var(--status-danger)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }
                : a.primary
                  ? { background: 'var(--brand)', color: ON_BRAND }
                  : { background: 'var(--surface-overlay)', color: 'var(--text-primary)' }}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
