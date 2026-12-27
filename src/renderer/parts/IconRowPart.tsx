/**
 * IconRowPart - the sidebar's icon row as a picture (2.1.3-beta.45, after an update).
 *
 * The row SidebarNav draws: its own items, in its order, with its icons and its classes. SidebarNav reads the settings and opens pages; this part reads
 * nothing and opens nothing, so a page that shows the app can stand it beside the other parts. `lit`: the page that is open, lit as the row lights it.
 */
import React from 'react'
import { navItems, PRIMARY_VIEWS, RAIL_BUTTON_EXPANDED, RAIL_ICON_FIT } from '../components/sidebar/SidebarNav'

const ITEM = `${RAIL_BUTTON_EXPANDED} flex items-center justify-center rounded-lg relative`

export default function IconRowPart({ lit }: { lit?: string }) {
  const item = (view: string, icon: React.ReactNode) => (
    <span key={view} data-view={view} data-lit={lit === view ? '' : undefined} className={`${ITEM} ${lit === view ? 'bg-surface0 rail-active' : 'text-overlay0'}`} style={lit === view ? { color: 'var(--accent)' } : undefined}>
      <span className={RAIL_ICON_FIT}>{icon}</span>
    </span>
  )
  return (
    <div className="px-2 pt-2 flex gap-0.5 items-center border-b border-surface0 pb-2" style={{ background: 'var(--surface-chrome)', color: 'var(--text-on-chrome)' }} aria-hidden="true" data-testid="icon-row-part">
      {navItems.filter((i) => PRIMARY_VIEWS.includes(i.view)).map((i) => item(i.view, i.icon))}
      <span className="w-px self-stretch my-1 bg-surface1 shrink-0" />
      {navItems.filter((i) => !PRIMARY_VIEWS.includes(i.view)).map((i) => item(i.view, i.icon))}
      {item('help', (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      ))}
    </div>
  )
}
