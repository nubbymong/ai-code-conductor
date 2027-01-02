import React from 'react'
import { useOccludesNativePanes, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import type { CustomCommand, CommandSection, CommandBand } from '../../stores/commandStore'
import type { CoreToolId } from '../../stores/commandBarStore'
import type { SessionCapabilities } from '../../lib/session-capabilities'
import { COMMAND_SWATCHES, swatchesFor, DEFAULT_COMMAND_COLOR } from '../../lib/command-swatches'
import { COMMAND_ICON_KEYS, CommandIcon } from '../command-icons'
import { chipTitle, sendToAllOffer, type Inapplicable } from './layout'
import { ON_BRAND, scrim } from '../ui/Dialog'
import { CardConnMark, type CardConn } from '../sidebar/Badges'
import { menuBlock, menuLabel, menuRule, type MenuEntry, type MenuItem as PartItem } from '../ui/ItemMenu'
import { SHOWS_IN_WORDS, showsInWord } from '../../lib/shows-in-words'
import { PLACE_WORDS } from '../../lib/command-place'
import { MENU_WORDS, asks } from '../ui/menuWords'
import { isBroadcastButton } from '../../lib/commandBroadcast'

/* ------------------------------------------------------------------------ */
/* Icon + colour quick picker (shared with the dialog)                        */
/* ------------------------------------------------------------------------ */

// It is drawn in the command menu's layer (the one menu part) as well as in
// the dialog. The part resets a button (border 0, font inherit) above any
// utility class, so the picker's borders and its small type are inline, and
// it looks the same in both.
const PICK_STYLE: React.CSSProperties = { background: 'var(--surface-base)', border: '1px solid var(--border-subtle)' }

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
          className={`w-7 h-7 rounded-md grid place-items-center focus-ring ${!icon ? 'ring-2 ring-[var(--brand)]' : ''}`}
          style={PICK_STYLE}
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
            className={`w-7 h-7 rounded-md grid place-items-center focus-ring ${icon === k ? 'ring-2 ring-[var(--brand)]' : ''}`}
            style={PICK_STYLE}
            title={k}
            aria-label={`Icon ${k}`}
            aria-pressed={icon === k}
            data-testid={`icon-pick-${k}`}
          >
            <CommandIcon icon={k} color={color} label={label} size={14} />
          </button>
        ))}
        {!expanded && (
          <button type="button" onClick={() => setExpanded(true)} className="h-7 px-2 rounded-md focus-ring" style={{ ...PICK_STYLE, color: 'var(--text-muted)', fontSize: 10, fontWeight: 600 }}>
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
            className={`w-4 h-4 rounded-full transition-all ${c.toUpperCase() === color.toUpperCase() ? 'scale-110' : ''}`}
            style={{ backgroundColor: c, border: `2px solid ${c.toUpperCase() === color.toUpperCase() ? '#fff' : 'transparent'}` }}
          />
        ))}
      </div>}
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* The menus, one per surface                                                */
/* ------------------------------------------------------------------------ */

/** What a command button's menu (16) shows, from plain values. */
export interface CommandMenuView {
  cmd: CustomCommand
  caps: SessionCapabilities
  /** Its band's own sections, in their order. */
  sections: readonly CommandSection[]
  /** The name of its section in its band (the chip's hover names it too). */
  sectionName?: string
  /** The tab has a saved config: This config only is there to move it to. */
  hasConfig: boolean
  /** Why it cannot run in THIS session (D5), or null: Run is refused too. */
  cannotRun: Inapplicable | null
  /** #450: the bar has a way to send a prompt (the preload's),
   *  so Broadcast… is offered where sendToAllOffer offers it. */
  canSend: boolean
}
export interface CommandMenuActions {
  onRun: () => void; onRunWithArgs: () => void; onSendToAll: () => void
  onEdit: () => void; onDuplicate: () => void
  onIcon: (key: string | undefined) => void; onColor: (hex: string) => void
  onTogglePin: () => void
  onShowIn: (band: CommandBand) => void
  onMoveToSection: (sectionId: string | undefined) => void
  onMove: (dir: 'left' | 'right' | 'start' | 'end') => void
  onDelete: () => void
}

/**
 * A command button's menu (16), on the one menu part: its name with its facts
 * as data (the chip's hover, D4), then what it does, then the button itself.
 * Show in, Move to section and Move are layers to the side; Show in and
 * Move to section tick where the button is now (Move ticks nothing); Icon
 * and colour's layer is the picker. A refused
 * item says its state in a few words; its sentence is its hover.
 */
export function commandMenu(v: CommandMenuView, a: CommandMenuActions): MenuEntry[] {
  const { cmd } = v
  const isPage = cmd.kind === 'page'
  const hasArgs = !isPage && !!(cmd.defaultArgs?.length || cmd.lastCustomArgs?.length)
  const isGlobal = cmd.scope === 'global'
  const cannot = v.cannotRun
  const sendToAll = v.canSend ? sendToAllOffer(cmd, v.caps) : null
  const showsIn = showsInWord(cmd)
  // R2 by the handler: a plain press of a broadcast button opens the
  // broadcast chooser (All, or the sessions picked) wherever the bar can send
  // from an agent session (CommandBar's runCommand, canBroadcast), so Run asks.
  const runAsks = isBroadcastButton(cmd) && v.canSend && !!v.caps.agent && !v.caps.isAsk
  // The header is the chip's hover (D4): its name, then each fact. Sliced off
  // by length, so a name with its own long dash does not leak into the facts.
  const facts = chipTitle(cmd, v.caps, v.sectionName).slice(cmd.label.length + 3)
  return [
    menuLabel('head', cmd.label, facts),
    ...(cmd.needsReview?.length ? [{ id: 'review', label: 'Review this button…', end: `(${cmd.needsReview.length})`, run: a.onEdit, testId: 'menu-review' }] : []),
    { id: 'run', label: isPage ? 'Open' : runAsks ? asks('Run') : 'Run', run: a.onRun, why: cannot?.why, hover: cannot?.reason, testId: 'menu-run' },
    ...(isPage ? [] : [{
      id: 'run-args', label: 'Run with arguments…', keys: 'Ctrl+click', run: a.onRunWithArgs,
      why: cannot?.why ?? (hasArgs ? null : 'No arguments set'), hover: cannot?.reason, testId: 'menu-run-args',
    }]),
    ...(sendToAll ? [{ id: 'send-all', label: 'Broadcast…', run: a.onSendToAll, why: sendToAll.why, hover: sendToAll.blockedBy ?? undefined, testId: 'menu-send-all' }] : []),
    menuRule('r1'),
    { id: 'edit', label: asks(MENU_WORDS.edit), run: a.onEdit, testId: 'menu-edit' },
    { id: 'duplicate', label: MENU_WORDS.duplicate, run: a.onDuplicate, testId: 'menu-duplicate' },
    {
      id: 'icon', label: 'Icon and colour', testId: 'menu-icon-colour',
      sub: [menuBlock('picker', () => <IconColourPicker icon={cmd.icon} color={cmd.color || DEFAULT_COMMAND_COLOR} label={cmd.label} onIcon={a.onIcon} onColor={a.onColor} compact />)],
    },
    { id: 'pin', label: cmd.pinned ? 'Unpin from bar' : 'Pin to bar', run: a.onTogglePin, testId: 'menu-pin' },
    menuRule('r2'),
    {
      // R2: a press on either place opens the scope question, so both end in
      // the ellipsis, the ticked one too, as the section menu's Move does.
      id: 'show-in', label: 'Show in', end: showsIn, testId: 'menu-show-in',
      sub: [
        { id: 'global', label: asks(SHOWS_IN_WORDS.global), tick: isGlobal, run: isGlobal ? undefined : () => a.onShowIn('global'), testId: 'menu-show-global' },
        // Where it shows now, ticked: a list's Selected configs, else This config only.
        { id: 'config', label: asks(isGlobal ? SHOWS_IN_WORDS.config : showsIn), tick: !isGlobal, run: isGlobal && v.hasConfig ? () => a.onShowIn('config') : undefined, why: isGlobal && !v.hasConfig ? 'No saved config' : null, testId: 'menu-show-session' },
      ],
    },
    {
      id: 'section', label: MENU_WORDS.moveToSection, testId: 'menu-move-section',
      sub: [
        { id: 'none', label: 'No section', tick: !cmd.sectionId, run: cmd.sectionId ? () => a.onMoveToSection(undefined) : undefined, testId: 'menu-section-none' },
        // A section's name is the user's: drawn as it is (R1 is for words).
        ...v.sections.map((s): PartItem => ({
          id: `s-${s.id}`, label: s.name, content: <span className="svc-mi-l">{s.name}</span>,
          tick: cmd.sectionId === s.id, run: cmd.sectionId === s.id ? undefined : () => a.onMoveToSection(s.id), testId: `menu-section-${s.id}`,
        })),
      ],
    },
    {
      id: 'move', label: MENU_WORDS.move, testId: 'menu-move',
      sub: [
        { id: 'left', label: 'Left', keys: 'Alt+←', run: () => a.onMove('left'), testId: 'menu-move-left' },
        { id: 'right', label: 'Right', keys: 'Alt+→', run: () => a.onMove('right'), testId: 'menu-move-right' },
        { id: 'start', label: 'To start', run: () => a.onMove('start'), testId: 'menu-move-start' },
        { id: 'end', label: 'To end', run: () => a.onMove('end'), testId: 'menu-move-end' },
      ],
    },
    menuRule('r3'),
    { id: 'delete', label: 'Delete…', red: true, run: a.onDelete, testId: 'menu-delete' },
  ]
}

/** What a core tool's menu shows: the tool's own items, as the bar has them. */
export interface CoreToolMenuView {
  tool: CoreToolId
  /** The tool's name (the bar's TOOL_LABEL). */
  title: string
  /** Partner, when the bar can show it: a far tab's two places (the
   *  session's machine by its own name, then This computer), or the one way
   *  in or back. Null: no way to show it from here. */
  partner: { machine: string } | { on: boolean; agent: string } | null
  /** The Agent Canvas's reviews waiting. */
  canvasQueue: number
  /** Where artifacts open (the app's one choice). */
  artifactsTarget: 'window' | 'pane'
  /** Hiding it asks a question first (the confirm card): the Partner tool,
   *  and Canvas or Browser while their pane is open. Then Hide this tool's two
   *  places end in the ellipsis (R2). */
  hideAsks: boolean
}
export interface CoreToolMenuActions {
  onPartnerPlace: (place: 'session' | 'here') => void
  onTogglePartner: () => void
  onSnapSettings: () => void
  onAddNote: () => void; onOpenNotes: () => void
  onShowQueue: () => void
  onOpenArtifacts: () => void; onArtifactsTarget: (target: 'window' | 'pane') => void
  onHide: (where: 'session' | 'everywhere') => void
}

/** A core tool's own items, above Hide this tool. */
function coreToolItems(v: CoreToolMenuView, a: CoreToolMenuActions): MenuEntry[] {
  switch (v.tool) {
    case 'partner':
      if (!v.partner) return []
      return 'machine' in v.partner
        ? [
            // A machine keeps the name it was given (R1 is for the app's words).
            { id: 'partner-machine', label: v.partner.machine, content: <span className="svc-mi-l">{v.partner.machine}</span>, run: () => a.onPartnerPlace('session'), testId: 'menu-partner-machine' },
            { id: 'partner-here', label: PLACE_WORDS.thisComputer, run: () => a.onPartnerPlace('here'), testId: 'menu-partner-this-computer' },
          ]
        : [{ id: 'partner-toggle', label: v.partner.on ? `Back to ${v.partner.agent}` : 'Partner terminal', run: a.onTogglePartner, testId: 'menu-partner-toggle' }]
    case 'snap':
      return [{ id: 'snap-settings', label: 'Screenshot settings…', run: a.onSnapSettings, testId: 'menu-snap-settings' }]
    case 'notes':
      return [
        { id: 'notes-add', label: asks(MENU_WORDS.addNote), run: a.onAddNote, testId: 'menu-notes-add' },
        { id: 'notes-open', label: 'Open notes', run: a.onOpenNotes, testId: 'menu-notes-open' },
      ]
    case 'canvas':
      return v.canvasQueue > 0 ? [{ id: 'canvas-queue', label: 'Show waiting', end: String(v.canvasQueue), run: a.onShowQueue, testId: 'menu-canvas-show-queue' }] : []
    case 'artifacts':
      // The app's one open-target choice (owner call 2026-08-26): the tick
      // marks it; picking writes it for every way in (this tool and the
      // session menu).
      return [
        { id: 'artifacts-open', label: MENU_WORDS.openArtifacts, run: a.onOpenArtifacts, testId: 'menu-artifacts-open' },
        menuLabel('open-in', 'Open in'),
        { id: 'artifacts-window', label: 'Separate window', tick: v.artifactsTarget === 'window', run: () => a.onArtifactsTarget('window'), testId: 'menu-artifacts-target-window' },
        { id: 'artifacts-pane', label: 'Browser pane', tick: v.artifactsTarget === 'pane', run: () => a.onArtifactsTarget('pane'), testId: 'menu-artifacts-target-pane' },
      ]
    default:
      return []
  }
}

/**
 * A core tool's menu (17), on the one menu part: the tool's name, its own
 * items, then Hide this tool, its two places in a layer to the side.
 */
export function coreToolMenu(v: CoreToolMenuView, a: CoreToolMenuActions): MenuEntry[] {
  const own = coreToolItems(v, a)
  // R2: a press that opens the confirm card asks first.
  const hide = (label: string) => (v.hideAsks ? asks(label) : label)
  return [
    menuLabel('head', v.title),
    ...own,
    ...(own.length ? [menuRule('r-own')] : []),
    {
      id: 'hide', label: 'Hide this tool', testId: 'menu-hide-tool',
      sub: [
        { id: 'hide-session', label: hide('In this session'), run: () => a.onHide('session'), testId: 'menu-hide-session' },
        { id: 'hide-everywhere', label: hide('Everywhere'), run: () => a.onHide('everywhere'), testId: 'menu-hide-everywhere' },
      ],
    },
  ]
}

/**
 * Command buttons v1 (approved 2026-12-11; ADR-040): the Partner tool's menu
 * (18) on a session that runs on another machine, on the one menu part. Two
 * places: the session's machine, by its own name, ending in the mark the
 * sidebar card gives its connection; then This computer, with the card's
 * this-computer mark. A place whose terminal is open says the one word
 * 'open'. Opened from the tool, it opens up from it at the window's foot.
 */
export function partnerMenu(v: {
  /** The session's machine, by its own name. */
  machine: string
  /** Its connection's mark (the card's: sidebar/cardState cardConnOf). */
  machineMark: React.ReactNode
  hereMark: React.ReactNode
  open: { session: boolean; here: boolean }
}, onPick: (place: 'session' | 'here') => void): MenuEntry[] {
  const end = (open: boolean, mark: React.ReactNode) => <span className="cb-mi-place">{open ? <span>open</span> : null}{mark}</span>
  return [
    // A machine keeps the name it was given (R1 is for the app's words).
    { id: 'machine', label: v.machine, content: <span className="svc-mi-l">{v.machine}</span>, end: end(v.open.session, v.machineMark), run: () => onPick('session'), testId: 'partner-menu-machine', attrs: { 'ux-id': 'cb-partner-remote' } },
    { id: 'here', label: PLACE_WORDS.thisComputer, end: end(v.open.here, v.hereMark), run: () => onPick('here'), testId: 'partner-menu-this-computer', attrs: { 'ux-id': 'cb-partner-local' } },
  ]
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

/** A section's colours: Default, then the swatches; the current one ringed.
 *  Inline styles: the part resets a button above any utility class. */
function SectionSwatches({ color, onColor }: { color?: string | null; onColor: (hex: string | undefined) => void }) {
  const dot: React.CSSProperties = { width: 16, height: 16, borderRadius: 9999, padding: 0 }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxWidth: 200, padding: '6px 8px' }} data-testid="section-swatches">
      <button type="button" onClick={() => onColor(undefined)} style={{ ...dot, background: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }} title="Default" aria-label="Default colour" />
      {COMMAND_SWATCHES.map((c) => (
        <button key={c} type="button" onClick={() => onColor(c)} style={{ ...dot, backgroundColor: c, border: `2px solid ${c === color ? '#fff' : 'transparent'}`, transform: c === color ? 'scale(1.1)' : undefined }} aria-label={`Colour ${c}`} />
      ))}
    </div>
  )
}

export interface SectionMenuView {
  section: CommandSection
  /** Its buttons: it keeps them when it goes. */
  count: number
  collapsed: boolean
  /** The tab has a saved config: This config only is there to move it to. */
  hasConfig: boolean
}
export interface SectionMenuActions {
  onRename: () => void; onColor: (hex: string | undefined) => void; onCollapse: () => void
  onMoveBand: (band: CommandBand) => void; onAddCommand: () => void; onDelete: () => void
}

/**
 * A section label's menu (19), on the one menu part: its name with where it
 * shows and its count as data; Rename…, Colour (the swatches in a layer to
 * the side); Collapse or Expand; Move to the other band (a layer; each asks
 * first); Add command…; Delete section, red, keeping its buttons.
 */
export function sectionMenu(v: SectionMenuView, a: SectionMenuActions): MenuEntry[] {
  const { section: s, count } = v
  const isGlobal = s.scope === 'global'
  return [
    menuLabel('head', s.name, `${isGlobal ? SHOWS_IN_WORDS.global : SHOWS_IN_WORDS.config} · ${count} button${count === 1 ? '' : 's'}`),
    { id: 'rename', label: asks(MENU_WORDS.rename), run: a.onRename, testId: 'menu-section-rename' },
    { id: 'colour', label: 'Colour', testId: 'menu-section-colour', sub: [menuBlock('swatches', () => <SectionSwatches color={s.color} onColor={a.onColor} />)] },
    menuRule('r1'),
    { id: 'collapse', label: v.collapsed ? 'Expand' : 'Collapse', run: a.onCollapse, testId: 'menu-section-collapse' },
    {
      id: 'move', label: MENU_WORDS.move, testId: 'menu-section-move',
      sub: [
        { id: 'to-global', label: asks(`To ${SHOWS_IN_WORDS.global}`), run: () => a.onMoveBand('global'), why: isGlobal ? 'Already here' : null, testId: 'menu-section-to-global' },
        { id: 'to-config', label: asks(`To ${SHOWS_IN_WORDS.config}`), run: () => a.onMoveBand('config'), why: !isGlobal ? 'Already here' : v.hasConfig ? null : 'No saved config', testId: 'menu-section-to-session' },
      ],
    },
    menuRule('r2'),
    { id: 'add', label: asks(MENU_WORDS.addCommand), run: a.onAddCommand, testId: 'menu-section-add' },
    menuRule('r3'),
    { id: 'delete', label: 'Delete section', red: true, end: `keeps its ${count}`, run: a.onDelete, testId: 'menu-section-delete' },
  ]
}

export interface BarMenuView {
  hiddenTools: ReadonlyArray<{ tool: CoreToolId; label: string }>
  /** Compact (2.1.3-beta.37): each button its symbol in a square. */
  compact: boolean
}
export interface BarMenuActions {
  /** Absent on the slim Ask bar (#465): it renders no bands, so a command
   *  added from here would be created and never appear (a dead end). */
  onAddCommand?: () => void; onAddSection?: () => void
  /** Absent on the slim Ask bar, which draws no command buttons. */
  onCompact?: (on: boolean) => void
  onShowTool: (tool: CoreToolId) => void; onManage: () => void; onHideBar: () => void
}

/**
 * The bar's own menu (20), on the one menu part: Add command…, Add
 * section…; Compact view, ticked while it is on; Show hidden tools, each in
 * a layer to the side (their count as data); Manage commands…; Hide command
 * bar. No choice of one row or two: the bar is one row (2.1.3-beta.38).
 */
export function barMenu(v: BarMenuView, a: BarMenuActions): MenuEntry[] {
  const n = v.hiddenTools.length
  return [
    ...(a.onAddCommand ? [{ id: 'add-command', label: asks(MENU_WORDS.addCommand), run: a.onAddCommand, testId: 'bar-add-command' }] : []),
    ...(a.onAddSection ? [{ id: 'add-section', label: asks(MENU_WORDS.addSection), run: a.onAddSection, testId: 'bar-add-section' }] : []),
    ...(a.onAddCommand || a.onAddSection ? [menuRule('r1')] : []),
    ...(a.onCompact ? [{ id: 'compact', label: MENU_WORDS.compactView, check: v.compact, run: () => a.onCompact?.(!v.compact), testId: 'bar-compact' }] : []),
    {
      id: 'show-hidden', label: 'Show hidden tools', testId: 'bar-show-hidden',
      end: n ? String(n) : undefined, why: n ? null : 'None hidden',
      sub: n ? v.hiddenTools.map((t) => ({ id: `show-${t.tool}`, label: `Show ${t.label}`, run: () => a.onShowTool(t.tool), testId: `bar-show-${t.tool}` })) : undefined,
    },
    menuRule('r2'),
    { id: 'manage', label: asks(MENU_WORDS.manageCommands), run: a.onManage, testId: 'bar-manage' },
    { id: 'hide', label: 'Hide command bar', run: a.onHideBar, testId: 'bar-hide' },
  ]
}

/**
 * A band's menu (21), on the one menu part: its name, where it shows in the
 * dialog's words (with the config's name as data on This config only); Add
 * command…, Add section…; Manage commands….
 */
export function bandMenu(v: { band: CommandBand; configName?: string }, a: {
  onAddCommand: () => void; onAddSection: () => void; onManage: () => void
}): MenuEntry[] {
  const isGlobal = v.band === 'global'
  return [
    menuLabel('head', isGlobal ? SHOWS_IN_WORDS.global : SHOWS_IN_WORDS.config, isGlobal ? undefined : v.configName),
    { id: 'add-command', label: asks(MENU_WORDS.addCommand), run: a.onAddCommand, testId: 'band-add-command' },
    { id: 'add-section', label: asks(MENU_WORDS.addSection), run: a.onAddSection, testId: 'band-add-section' },
    menuRule('r1'),
    { id: 'manage', label: asks(MENU_WORDS.manageCommands), run: a.onManage },
  ]
}

/**
 * The Add caret's menu (22), on the one menu part: Add command…, Add
 * section…, Add note… (while Notes shows), Review {n} commands… (while the
 * upgrade review tagged some), Manage commands….
 */
export function addMenu(v: { reviewCount: number; notesEnabled: boolean }, a: {
  onAddCommand: () => void; onAddSection: () => void; onAddNote?: () => void; onReview: () => void; onManage: () => void
}): MenuEntry[] {
  const n = v.reviewCount
  return [
    { id: 'add-command', label: asks(MENU_WORDS.addCommand), run: a.onAddCommand, testId: 'add-command' },
    { id: 'add-section', label: asks(MENU_WORDS.addSection), run: a.onAddSection, testId: 'add-section' },
    ...(v.notesEnabled && a.onAddNote ? [{ id: 'add-note', label: asks(MENU_WORDS.addNote), run: a.onAddNote, testId: 'add-note' }] : []),
    ...(n > 0 ? [menuRule('r-review'), { id: 'review', label: asks(`Review ${n} command${n === 1 ? '' : 's'}`), run: a.onReview, testId: 'add-review' }] : []),
    menuRule('r-manage'),
    { id: 'manage', label: asks(MENU_WORDS.manageCommands), run: a.onManage, testId: 'add-manage' },
  ]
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
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: scrim(0.4) }} data-testid={testId ?? 'command-confirm'}>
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
