import React from 'react'
import { ConfigSection } from '../../stores/configStore'
import { GroupFlagMarks, type GroupFlags } from './Badges'
import GroupHead from './GroupHead'

interface SessionSectionHeaderProps {
  section: ConfigSection
  collapsed?: boolean
  onToggleCollapse: () => void
  onCloseAll: () => void
  /** What its cards say while it is closed: how many need you, how many
   *  carry an alert (planning #567, mockup v7 .grp-flags). */
  flags?: GroupFlags
}

/** A section's header in Running: the same one header (GroupHead) and the
 *  same Close as a group's. */
export default function SessionSectionHeader({ section, collapsed, onToggleCollapse, onCloseAll, flags }: SessionSectionHeaderProps) {
  return (
    <GroupHead
      name={section.name}
      collapsed={collapsed}
      onToggle={onToggleCollapse}
      foldLabel={collapsed ? 'Expand section' : 'Collapse section'}
      nameTestId="section-header-name"
      nameTitle={section.name}
      after={collapsed && flags ? <GroupFlagMarks {...flags} /> : undefined}
      actions={[{ label: 'Close', ariaLabel: 'Close all sessions in section', glyph: 'close', onPress: onCloseAll, testId: 'section-header-close' }]}
    />
  )
}
