import React from 'react'
import { ConfigSection } from '../../stores/configStore'
import { GroupFlagMarks, type GroupFlags } from './Badges'

interface SessionSectionHeaderProps {
  section: ConfigSection
  collapsed?: boolean
  onToggleCollapse: () => void
  onCloseAll: () => void
  /** What its cards say while it is closed: how many need you, how many
   *  carry an alert (planning #567, mockup v7 .grp-flags). */
  flags?: GroupFlags
}

export default function SessionSectionHeader({ section, collapsed, onToggleCollapse, onCloseAll, flags }: SessionSectionHeaderProps) {
  return (
    <div className="flex items-center gap-1 py-1.5 px-1 rounded hover:bg-surface0/20 transition-colors group/ssection">
      <button
        onClick={onToggleCollapse}
        aria-label={collapsed ? 'Expand section' : 'Collapse section'}
        className="p-0.5 text-overlay0 hover:text-text transition-colors focus-ring"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"
          style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 150ms' }}>
          <polygon points="2,2 8,5 2,8" />
        </svg>
      </button>
      <span className="grp-name text-[10px] leading-4 font-bold uppercase tracking-widest text-overlay1 truncate flex-1" data-testid="section-header-name">
        {section.name}
      </span>
      {collapsed && flags && <GroupFlagMarks {...flags} />}
      <button
        onClick={onCloseAll}
        className="p-0.5 rounded hover:bg-surface1 text-overlay1 hover:text-red opacity-0 group-hover/ssection:opacity-100 transition-opacity focus-ring"
        title="Close all sessions in section"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2"><line x1="2" y1="2" x2="8" y2="8"/><line x1="8" y1="2" x2="2" y2="8"/></svg>
      </button>
    </div>
  )
}
