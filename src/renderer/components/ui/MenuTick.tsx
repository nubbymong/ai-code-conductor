import React from 'react'

/** The check of a ticked menu switch (menuitemcheckbox): the sidebar's Compact
 *  view and the command bar menu's Compact view draw this one mark. Off, it is
 *  drawn and unseen, so the row keeps its width. `className` is the row's own
 *  spacing. `colour` is the tick's own colour, where it is not the accent
 *  (an account's: the Start session dialog's Account menu and Switch
 *  account's layer, as Switch account v3 draws it); the accent when absent. */
export function MenuTick({ on, className, colour }: { on: boolean; className?: string; colour?: string }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
      style={{ opacity: on ? 1 : 0, color: colour ?? 'var(--accent)' }}
      data-testid="menu-tick"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}
