import React from 'react'

/**
 * One small header for every group in the sidebar, in both views
 * (2.1.3-beta.33 lane SB; the approved "Sidebar and title bar" mockup v8,
 * canvas 5b62f2d2c19a90a247b94b0e, its .grp-head): the fold, the name as the
 * user typed it at 10px on 16px (no capitals forced on it), then the group's
 * own actions, there under the pointer or the keys (.grp-acts, .grp-act).
 * A group, "Ungrouped" and Quick Start all draw it, in Saved and
 * in Running, so no header can differ from another (the owner's note of
 * 2026-12-09: "the top section has s different font to the reduced ones they
 * should all be slall"). The look is styles.css's alone.
 */

export type GroupActGlyph = 'start' | 'close' | 'delete'

export interface GroupAct {
  /** What the action does, in a word or two: its hover and its name. */
  label: string
  /** A fuller name for assistive technology, when the word alone is not. */
  ariaLabel?: string
  glyph: GroupActGlyph
  /** Shown, and does nothing. */
  off?: boolean
  onPress: () => void
  testId?: string
}

/** The action's mark, on the 10-unit grid the headers share. */
export function GroupActMark({ glyph }: { glyph: GroupActGlyph }) {
  if (glyph === 'start') {
    return <svg viewBox="0 0 8 10" fill="currentColor" aria-hidden><path d="M0 0l8 5-8 5z" /></svg>
  }
  if (glyph === 'delete') {
    return (
      <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
        <path d="M1.5 2.5h7M4 2.5V1.5h2v1M2.5 2.5l.5 6h4l.5-6" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
      <path d="M2 2l6 6M8 2l-6 6" />
    </svg>
  )
}

/** The name's field while a group is renamed (Saved's header and Running's
 *  share it): Enter or leaving it keeps the name, Escape drops the change. */
export function GroupRenameInput({ value, inputRef, onChange, onFinish, onCancel }: {
  value: string
  inputRef: React.RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
  onFinish: () => void
  onCancel: () => void
}) {
  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onFinish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onFinish()
        if (e.key === 'Escape') onCancel()
      }}
      className="grp-edit"
      aria-label="Name"
    />
  )
}

/** The fold's twisty: a small triangle that turns as its list folds away. */
export function GroupTwisty() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden>
      <polygon points="2,2 8,5 2,8" />
    </svg>
  )
}

interface GroupHeadProps {
  /** The header's name: the group's own, or "Ungrouped". */
  name: React.ReactNode
  collapsed?: boolean
  onToggle: () => void
  /** The fold's name for assistive technology and its hover. */
  foldLabel?: string
  /** No actions of its own ("Ungrouped" in Saved). */
  plain?: boolean
  actions?: readonly GroupAct[]
  /** What follows the name while it is closed (its cards' flags). */
  after?: React.ReactNode
  /** In place of the name while it is renamed. */
  renaming?: React.ReactNode
  onNameDoubleClick?: () => void
  onNameContextMenu?: (e: React.MouseEvent) => void
  nameTitle?: string
  onContextMenu?: (e: React.MouseEvent) => void
  testId?: string
  nameTestId?: string
  toggleTestId?: string
  /** 2.1.3-beta.37 lane DR37: the header is where its group is dragged from,
   *  to a new place among the groups of its list (never while it is renamed). */
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  /** Alt+Up / Alt+Down while the focus is in the header: its group one place
   *  up or down in its list, by the drag's rule. */
  onMove?: (step: -1 | 1) => void
}

/** 2.1.3-beta.37 lane DR37: what a group's header is given to be dragged,
 *  or moved by the keys (Saved's GroupHeader and Running's SessionGroupHeader
 *  pass it on as it is). */
export type GroupDrag = Required<Pick<GroupHeadProps, 'onDragStart' | 'onDragEnd' | 'onMove'>> & { draggable: boolean }

/** Alt+Up / Alt+Down, and nothing else: the step it asks for, or null. */
function moveStep(e: React.KeyboardEvent): -1 | 1 | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
  return e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : null
}

export default function GroupHead({
  name, collapsed, onToggle, foldLabel, plain, actions, after, renaming,
  onNameDoubleClick, onNameContextMenu, nameTitle, onContextMenu, testId, nameTestId, toggleTestId,
  draggable, onDragStart, onDragEnd, onMove,
}: GroupHeadProps) {
  const acts = plain ? [] : actions ?? []
  const dragsNow = !!draggable && !renaming
  return (
    <div
      className="grp-head"
      data-plain={acts.length === 0 ? '' : undefined}
      onContextMenu={onContextMenu}
      data-testid={testId}
      draggable={dragsNow || undefined}
      onDragStart={dragsNow ? onDragStart : undefined}
      onDragEnd={dragsNow ? onDragEnd : undefined}
      onKeyDown={onMove ? (e) => {
        const step = moveStep(e)
        // The name's field keeps its own keys while the group is renamed.
        if (step === null || e.target instanceof HTMLInputElement) return
        // Consumed here, at either end too: the list's own Alt+Up/Down
        // would otherwise move the card its ring is on.
        e.preventDefault()
        e.stopPropagation()
        onMove(step)
      } : undefined}
    >
      <button
        type="button"
        className="grp-tw focus-ring"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={foldLabel ?? (collapsed ? 'Expand' : 'Collapse')}
        aria-keyshortcuts={onMove ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        title={collapsed ? 'Expand' : 'Collapse'}
        data-testid={toggleTestId}
      >
        <GroupTwisty />
      </button>
      {renaming ?? (
        <span
          className="grp-name"
          data-testid={nameTestId}
          onDoubleClick={onNameDoubleClick}
          onContextMenu={onNameContextMenu}
          title={nameTitle}
        >
          {name}
        </span>
      )}
      {after}
      {acts.length > 0 && (
        <span className="grp-acts">
          {acts.map((a) => (
            <button
              key={a.label}
              type="button"
              className="grp-act"
              data-do={a.glyph}
              disabled={a.off}
              onClick={(e) => { e.stopPropagation(); a.onPress() }}
              title={a.label}
              aria-label={a.ariaLabel ?? a.label}
              data-testid={a.testId}
            >
              <GroupActMark glyph={a.glyph} />
            </button>
          ))}
        </span>
      )}
    </div>
  )
}
