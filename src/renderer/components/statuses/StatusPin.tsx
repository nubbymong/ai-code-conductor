import React from 'react'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): a group's pin, in its row of the
 * fly-out. Pinned, the group sits on the bar as it always has; not pinned, only its news does. A real
 * button with one name ('Pin Claude') that says whether it is pressed with aria-pressed, as the approved screen has
 * it (a toggle that renames itself is read as another button), so the state is not only a colour. Its hover says what
 * a press does: Pin, Unpin.
 */
export function StatusPin({ id, label, pinned, onToggle }: { id: string; label: string; pinned: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="st-pin titlebar-no-drag"
      aria-pressed={pinned}
      aria-label={`Pin ${label}`}
      title={pinned ? 'Unpin' : 'Pin'}
      onClick={onToggle}
      data-testid={`status-pin-${id}`}
      data-ux-id={`status-pin-${id}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden focusable="false">
        <path className="st-pin-head" d="M9 3.5h6l-.9 6.3 3.4 3.4v1.3h-11v-1.3l3.4-3.4L9 3.5z" />
        <path d="M12 14.5V21" />
      </svg>
    </button>
  )
}
