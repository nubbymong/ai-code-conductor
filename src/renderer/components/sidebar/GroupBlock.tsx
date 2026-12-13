import React from 'react'
import type { DropPlace } from '../../utils/reorderWithinScope'

/**
 * One group in the sidebar, its header and its cards, as one block
 * (2.1.3-beta.37 lane DR37). The group is dragged by its header
 * (GroupHead); the whole block is where another group of its list can be
 * dropped, above it or below it by which half of the block the pointer is
 * over, so a drop over one of its cards lands by the group, not the card.
 * The drop line is the card's (.cd-drop), drawn on the side the group would
 * land on; the group a drop or a key moved settles into its place.
 */
export default function GroupBlock({ groupId, dropLine, settling, onDragOver, onDragLeave, onDrop, children }: {
  groupId: string
  /** Where a drop of the dragged group would land, while it is over this block. */
  dropLine?: DropPlace
  /** This group was just moved: it settles in (styles.css, .grp-block). */
  settling?: boolean
  onDragOver: (e: React.DragEvent) => void
  onDragLeave: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  children: React.ReactNode
}) {
  return (
    <div
      className="grp-block mb-1"
      data-group-id={groupId}
      data-settle={settling ? '' : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dropLine && (
        <span aria-hidden className="cd-drop" data-testid="group-drop-line" data-place={dropLine} style={{ [dropLine === 'before' ? 'top' : 'bottom']: -3 }} />
      )}
      {children}
    </div>
  )
}
