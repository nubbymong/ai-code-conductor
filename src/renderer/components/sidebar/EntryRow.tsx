import React from 'react'
import type { TerminalConfig } from '../../stores/configStore'
import { Cap, CapLogo } from '../ui/Cap'
import { CardGlyph, ContainerGlyph, harnessGlyph, harnessName, PERSISTENT_TITLE, containerBadgeTitle } from './Badges'
import type { PersistentKeeper } from './transportBadge'
import { runningCountLabel } from './sessionsPanelState'
import { MULTI_SPAWN_MAX_COUNT, resolveMultiSpawnCount, stepMultiSpawnCount } from '../../utils/multiSpawn'

/** The harness a row starts, as the card's harness pill names it. */
export type EntryHarness = Parameters<typeof harnessName>[0]
/** How a row connects: this computer, SSH, SSH Persistent, a container. */
export type EntryConn = 'local' | 'ssh' | 'pssh' | 'box'

/** The test ids a surface gives its rows' parts, so each surface keeps its own. */
export interface EntryRowIds {
  row: string
  tick: string
  lock: string
  dot: string
  why: string
  /** The chip of a start that failed. */
  failed: string
  count: string
  more: string
  spawn: string
}

export const SAVED_ROW_IDS: EntryRowIds = {
  row: 'config-row', tick: 'config-row-select-checkbox', lock: 'config-row-select-lock', dot: 'config-row-identity-dot',
  why: 'config-row-provider-off', failed: 'config-row-start-failed', count: 'config-row-running-count', more: 'config-row-more', spawn: 'config-row-multi-spawn',
}
export const QUICK_START_ROW_IDS: EntryRowIds = {
  row: 'quick-start-item', tick: 'quick-start-select-checkbox', lock: 'quick-start-select-lock', dot: 'quick-start-identity-dot',
  why: 'quick-start-why', failed: 'quick-start-start-failed', count: 'quick-start-running-count', more: 'quick-start-more', spawn: 'quick-start-multi-spawn',
}

/** What a row says when its last start ended with nothing started. */
export const NOT_STARTED_SAY = 'Not started'

interface EntryRowProps {
  config: TerminalConfig
  ids: EntryRowIds
  harness: EntryHarness
  /** Its own colour (a CSS colour): the dot and the left line. */
  colour: string
  conn: EntryConn
  /** What keeps an SSH Persistent row's sessions, for the pill's title. */
  keeper?: PersistentKeeper
  container?: string
  /** Where it runs, when that is not this computer. */
  machine?: string
  machineTitle?: string
  runningCount: number
  /** Why it cannot start (a provider switched off), and that in a word or two. */
  blockedReason?: string
  blockedTag?: string
  /** A running one-at-a-time entry: it cannot start another, or be ticked. */
  spawnBlocked: boolean
  /** Its last start ended with nothing started (a tab that never started,
   *  and no copy running): the row says so, and a click starts it again. */
  failed?: boolean
  /** A session of it is on its way (attaching or restarting): the row is lit
   *  with a line until the session's first output. A click still opens it. */
  starting?: boolean
  /** Allow Multi Spawn: how many a start starts, stepped by the ×N chip. */
  multiSpawn: boolean
  selectMode?: boolean
  selected?: boolean
  /** Left of the pill: SSH Persistent's re-attachable count, when there is one. */
  reattach?: React.ReactNode
  cannotSelectSay: string
  onStart: () => void
  onLaunchMany?: (n: number) => void
  onSpawnCountChange?: (n: number) => void
  onOpen?: () => void
  onToggleSelected?: () => void
  onBlockedSelect?: (anchor: HTMLElement) => void
  onPromptHoverOut?: () => void
  onContextMenu: (e: React.MouseEvent) => void
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  dropLine?: 'before' | 'after'
  onMove?: (step: -1 | 1) => void
  dim?: boolean
  found?: boolean
}

/**
 * One saved entry as a one-line session card (2.1.3-beta.33 lane SB; the
 * approved "Sidebar and title bar" mockup v8, canvas
 * 5b62f2d2c19a90a247b94b0e, .q2-row): the same drawing in Saved and in Quick
 * Start. From the left: its colour, its harness, its name; at the right the
 * machine's name where it is not this computer, then one pill: how it
 * connects and how many are running. The row is the button: a click starts
 * it (a Multi Spawn entry starts its count), or opens its session while one
 * runs; under the pointer the logo gives way to what a click will do. Its
 * other actions are behind More and on right-click.
 */
export default function EntryRow(p: EntryRowProps) {
  const { config, ids } = p
  const running = p.runningCount > 0
  const off = p.blockedReason !== undefined
  const copies = resolveMultiSpawnCount(config.multiSpawnCount)
  const copiesSay = copies === 1 ? '1 copy' : `${copies} copies`
  const spawnShown = p.multiSpawn && !p.selectMode && !running
  // A start that failed: the row says so in its chip (mockup v8
  // data-state="failed"); it can still be started, which tries again.
  const failed = !off && !running && p.failed === true
  // An entry that cannot start (its provider is off) cannot be ticked
  // either, so Start N never counts what would be refused (review finding 1;
  // mockup v8 act(): an off row that is not running does nothing at all).
  const offIdle = off && !running
  const say = offIdle ? p.blockedReason!
    : p.selectMode
      ? (off ? `${config.label}` : p.spawnBlocked ? p.cannotSelectSay : `${p.selected ? 'Deselect' : 'Select'} ${config.label}`)
      : running ? `Open ${config.label}`
        : p.multiSpawn ? `Start ${copiesSay} of ${config.label}` : `Start ${config.label}`

  const activate = (anchor: HTMLElement) => {
    if (offIdle) return
    if (p.selectMode) {
      if (off) return
      if (p.spawnBlocked) p.onBlockedSelect?.(anchor)
      else p.onToggleSelected?.()
      return
    }
    if (running) { p.onOpen?.(); return }
    if (p.multiSpawn && p.onLaunchMany) p.onLaunchMany(copies)
    else p.onStart()
  }

  const connTitle = p.conn === 'pssh' ? PERSISTENT_TITLE[p.keeper ?? 'tmux']
    : p.conn === 'ssh' ? 'SSH session'
      : p.conn === 'box' ? containerBadgeTitle(p.container)
        : undefined
  const connTestId = p.conn === 'pssh' ? 'ssh-persistent-badge' : p.conn === 'ssh' ? 'ssh-badge' : p.conn === 'box' ? 'ssh-container-badge' : undefined
  const pillSay = [connTitle, running ? runningCountLabel(p.runningCount) : undefined].filter(Boolean).join(', ')
  // The reason's last words stay as the row narrows (styles.css .q2-why-w):
  // "Claude Code off" reads "off", and one not set up "not set up".
  const tag = p.blockedTag ?? ''
  const tail = /(?:^|\s)((?:not set up|off))$/.exec(tag)
  const tagLead = tail ? tag.slice(0, tag.length - tail[1].length) : ''
  const tagTail = tail ? tail[1] : tag

  return (
    <div
      className="q2-row"
      role="button"
      tabIndex={0}
      title={failed ? NOT_STARTED_SAY : say}
      aria-label={say}
      aria-disabled={offIdle ? true : undefined}
      aria-busy={running && p.starting ? true : undefined}
      aria-keyshortcuts={p.onMove ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      style={{ ['--own' as string]: p.colour } as React.CSSProperties}
      data-harness={p.harness}
      data-conn={p.conn}
      data-state={running ? 'running' : failed ? 'failed' : 'ready'}
      data-starting={running && p.starting ? '' : undefined}
      data-off={off ? '' : undefined}
      data-picked={p.selectMode && p.selected ? '' : undefined}
      data-ticking={p.selectMode ? '' : undefined}
      data-locked={p.selectMode && p.spawnBlocked ? '' : undefined}
      data-dim={p.dim ? '' : undefined}
      data-found={p.found ? '' : undefined}
      data-testid={ids.row}
      data-config-id={config.id}
      onClick={(e) => activate(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if ((e.key === 'Enter' || e.key === ' ') && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          activate(e.currentTarget)
          return
        }
        // planning #542: Alt+Up and Alt+Down move the row inside its own list.
        if (!p.onMove || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        p.onMove(e.key === 'ArrowUp' ? -1 : 1)
      }}
      onContextMenu={p.onContextMenu}
      draggable={p.draggable}
      onDragStart={p.onDragStart}
      onDragOver={p.onDragOver}
      onDragLeave={p.onDragLeave}
      onDrop={p.onDrop}
      onDragEnd={p.onDragEnd}
    >
      {p.dropLine && (
        <span aria-hidden className="cd-drop" data-testid="drop-line" data-place={p.dropLine} style={{ [p.dropLine === 'before' ? 'top' : 'bottom']: -3 }} />
      )}
      <span className="sv-dot" aria-hidden data-testid={ids.dot} />
      <span className="q2-lead">
        <span className="q2-face q2-logo" role="img" aria-label={harnessName(p.harness)} title={harnessName(p.harness)} data-testid={`type-badge-${p.harness}`}>
          <CardGlyph name={harnessGlyph(p.harness)} />
        </span>
        <span className="q2-face q2-act" aria-hidden>
          {running
            ? <svg className="q2-g-open" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7" /><path d="M8 7h9v9" /></svg>
            : <svg className="q2-g-play" viewBox="0 0 8 10" fill="currentColor"><path d="M0 0l8 5-8 5z" /></svg>}
        </span>
        {p.selectMode && !off && (p.spawnBlocked ? (
          <button
            type="button"
            className="q2-face q2-tick q2-lock"
            tabIndex={-1}
            onClick={(e) => { e.stopPropagation(); p.onBlockedSelect?.(e.currentTarget) }}
            onMouseEnter={(e) => p.onBlockedSelect?.(e.currentTarget)}
            onMouseLeave={p.onPromptHoverOut}
            aria-label={p.cannotSelectSay}
            title={p.cannotSelectSay}
            data-testid={ids.lock}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            role="checkbox"
            className="q2-face q2-tick"
            tabIndex={-1}
            aria-checked={!!p.selected}
            onClick={(e) => { e.stopPropagation(); p.onToggleSelected?.() }}
            aria-label={`${p.selected ? 'Deselect' : 'Select'} ${config.label}`}
            data-testid={ids.tick}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </button>
        ))}
      </span>
      <span className="q2-name">{config.label}</span>
      {off && (
        <span className="q2-why" data-why="off" title={p.blockedReason} data-testid={ids.why}>
          <span className="q2-why-w">{tagLead}</span>{tagTail}
        </span>
      )}
      {failed && (
        <span className="q2-why" data-why="failed" title={NOT_STARTED_SAY} data-testid={ids.failed}>
          <span className="q2-why-w">{NOT_STARTED_SAY}</span>
        </span>
      )}
      <span className="q2-end">
        <button
          type="button"
          className="q2-more"
          tabIndex={-1}
          aria-haspopup="menu"
          aria-label="More"
          title="More"
          onClick={(e) => { e.stopPropagation(); e.preventDefault(); p.onContextMenu(e) }}
          data-testid={ids.more}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
        {p.machine && (
          <span className="q2-mach meta" title={p.machineTitle ?? p.machine} data-testid={`${ids.row}-machine`}>
            <span className="q2-mach-n">{p.machine}</span>
          </span>
        )}
        {p.reattach}
        {spawnShown && (
          // How many a start starts (1 to 9, kept on the entry): one step
          // per press. The row's click starts that many.
          <button
            type="button"
            className="q2-mult"
            data-testid={ids.spawn}
            onClick={(e) => { e.stopPropagation(); p.onSpawnCountChange?.(stepMultiSpawnCount(copies)) }}
            aria-label={`How many of ${config.label}: ${copies} of ${MULTI_SPAWN_MAX_COUNT}`}
            title="How many"
          >
            <span aria-hidden>×</span><span data-testid={`${ids.spawn}-count`}>{copies}</span>
          </button>
        )}
        {(p.conn !== 'local' || running) && (
          <span className="q2-pill" data-conn={p.conn}>
            <Cap label={pillSay} title={connTitle ?? runningCountLabel(p.runningCount)} testId={connTestId}>
              {p.conn !== 'local' && (
                <CapLogo conn={p.conn}>
                  {p.conn === 'box' ? <ContainerGlyph size={10} /> : p.conn === 'pssh' ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                  ) : null}
                  {p.conn !== 'box' && <span className="conn-w">SSH</span>}
                </CapLogo>
              )}
              {running && <span className="q2-n" title={runningCountLabel(p.runningCount)} data-testid={ids.count}>{p.runningCount}</span>}
            </Cap>
          </span>
        )}
      </span>
      {/* A session of it is on its way: a line runs under the row until its
          first output (styles.css .q2-line); none under reduced motion. */}
      <span className="q2-line" aria-hidden><i /></span>
    </div>
  )
}
